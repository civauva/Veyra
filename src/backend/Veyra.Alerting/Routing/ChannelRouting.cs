using Npgsql;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Time;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Routing;

/// <summary>
/// Who each channel is for, kept in memory (ADR 0065): every channel that is switched on, with its team's or its
/// owner's scope, its owner's follows, and its quiet hours' zone. The stores read it before the transaction that
/// changes an alert or an incident, decide in C# which channels hear what, and pass the channels to the queueing SQL,
/// so the transaction reads no table of Access and no channel.
/// </summary>
/// <remarks>
/// <para>
/// The routes are kept for <c>keep</c>, a minute where the module registers it, and read again at once when a channel
/// or a follow changes here, or a team changes in Access. A change made on another Veyra instance counts within the
/// minute.
/// </para>
/// <para>
/// A person whose account is gone has their own channel and their follows deleted when the routes are read next.
/// </para>
/// </remarks>
internal sealed class ChannelRouting
{
    private static readonly IReadOnlyDictionary<string, CheckHealth> _noChecks = new Dictionary<string, CheckHealth>();

    private readonly ChannelStore _channels;
    private readonly FollowStore _follows;
    private readonly ITeamAudiences? _teams;
    private readonly IPeopleAudiences? _people;
    private readonly IUptimeHealth? _checks;
    private readonly TimeProvider _clock;
    private readonly TimeSpan _keep;

    private Known? _known;

    /// <summary>Creates the routing.</summary>
    /// <param name="dataSource">The PostgreSQL connection pool, for the channels and follows.</param>
    /// <param name="teams">
    /// The teams' scopes, from Access; <see langword="null"/> where Access is not registered, as in tests of this
    /// module alone, and then team channels hear nothing.
    /// </param>
    /// <param name="people">
    /// People's accounts and scopes, from Access; <see langword="null"/> where Access is not registered, and then
    /// personal channels hear nothing.
    /// </param>
    /// <param name="clock">The clock the routes age by.</param>
    /// <param name="keep">How long the routes are kept; zero reads them for every decision.</param>
    /// <param name="checks">
    /// The uptime checks, which people follow by ID while their alerts name them by name; <see langword="null"/> where
    /// Uptime is not registered, and then a followed check is matched by what the follow names.
    /// </param>
    public ChannelRouting(
        NpgsqlDataSource dataSource,
        ITeamAudiences? teams = null,
        IPeopleAudiences? people = null,
        TimeProvider? clock = null,
        TimeSpan keep = default,
        IUptimeHealth? checks = null)
    {
        _channels = new ChannelStore(dataSource);
        _follows = new FollowStore(dataSource);
        _teams = teams;
        _people = people;
        _checks = checks;
        _clock = clock ?? TimeProvider.System;
        _keep = keep;
    }

    /// <summary>The routes of every channel that is switched on, as they are now or at most a minute ago.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The routes.</returns>
    public async Task<IReadOnlyList<ChannelRoute>> CurrentAsync(CancellationToken cancellationToken)
    {
        var now = _clock.GetUtcNow();
        var version = _teams?.Version ?? 0;

        if (_known is { } known && now - known.At < _keep && known.Version == version)
        {
            return known.Routes;
        }

        var routes = await LoadAsync(cancellationToken);
        _known = new Known(now, version, routes);

        return routes;
    }

    /// <summary>
    /// Forgets the routes, after a channel or a follow changed, so the next decision reads them again.
    /// </summary>
    public void Forget() => _known = null;

    /// <summary>
    /// Who a channel is for, as they are now: read when a message goes, so a changed address, a switched-off account,
    /// or a deleted team counts at once.
    /// </summary>
    /// <param name="channel">The channel.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>Its audience.</returns>
    public async Task<ChannelAudience> AudienceAsync(NotificationChannel channel, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(channel);

        if (channel.OwnerUserId is { } owner)
        {
            var follows = channel.OnlyFollowed
                ? Resolved(await _follows.ListAsync(owner, cancellationToken), await ChecksAsync(cancellationToken))
                : null;
            var person = _people is null ? null : await _people.FindAsync(owner, cancellationToken);

            return Personal(person, follows);
        }

        return await SharedAsync(channel, cancellationToken);
    }

    private async Task<IReadOnlyList<ChannelRoute>> LoadAsync(CancellationToken cancellationToken)
    {
        await ForgetGonePeopleAsync(cancellationToken);

        var channels = await _channels.ListEnabledAsync(cancellationToken);
        var owners = channels
            .Where(channel => channel.OnlyFollowed && channel.OwnerUserId is not null)
            .Select(channel => channel.OwnerUserId!.Value)
            .ToList();
        var follows = owners.Count == 0
            ? Enumerable.Empty<FollowedBlock>().ToLookup(_ => Guid.Empty)
            : await _follows.ListForAsync(owners, cancellationToken);
        var checks = owners.Count == 0 ? _noChecks : await ChecksAsync(cancellationToken);
        var routes = new List<ChannelRoute>(channels.Count);

        foreach (var channel in channels)
        {
            ChannelAudience audience;

            if (channel.OwnerUserId is { } owner)
            {
                var person = _people is null ? null : await _people.FindAsync(owner, cancellationToken);
                audience = Personal(person, channel.OnlyFollowed ? Resolved(follows[owner], checks) : null);
            }
            else
            {
                audience = await SharedAsync(channel, cancellationToken);
            }

            routes.Add(ChannelRoute.For(channel, audience));
        }

        return routes;
    }

    // A shared channel is for everyone, or for one team as Access sees it now.
    private async Task<ChannelAudience> SharedAsync(NotificationChannel channel, CancellationToken cancellationToken)
    {
        var zone = ZoneOf(channel.Quiet?.TimeZone);

        if (channel.TeamId is not { } teamId)
        {
            return ChannelAudience.Everyone(zone);
        }

        var team = _teams is null ? null : await _teams.FindAsync(teamId, cancellationToken);

        return team switch
        {
            null => ChannelAudience.Silent(ChannelAudience.TeamGone, zone),
            { MayViewAlerts: false } => ChannelAudience.Silent(ChannelAudience.TeamWithoutAlerts, zone),
            _ => ChannelAudience.Everyone(zone) with { Scope = team.Scope },
        };
    }

    // A person hears what they see, at their own address, in their own zone; nothing once their account is off.
    private static ChannelAudience Personal(PersonAudience? person, IReadOnlySet<FollowedBlock>? follows)
    {
        var zone = ZoneOf(person?.TimeZone);

        return person switch
        {
            null => ChannelAudience.Silent(ChannelAudience.AccountGone, zone),
            { Enabled: false } => ChannelAudience.Silent(ChannelAudience.AccountOff, zone),
            { MayViewAlerts: false } => ChannelAudience.Silent(ChannelAudience.AccountWithoutAlerts, zone),
            _ => new ChannelAudience(person.Scope, null, follows, person.Email, zone),
        };
    }

    // People follow a check by its ID, which its page's address uses; its alerts name it by its name.
    private static HashSet<FollowedBlock> Resolved(
        IEnumerable<FollowedBlock> follows,
        IReadOnlyDictionary<string, CheckHealth> checks) =>
    [
        .. follows.Select(follow =>
            follow.Kind == AlertBlockKind.Check && checks.TryGetValue(follow.Name, out var check)
                ? new FollowedBlock(AlertBlockKind.Check, check.Environment, check.Name)
                : follow),
    ];

    private async Task<IReadOnlyDictionary<string, CheckHealth>> ChecksAsync(CancellationToken cancellationToken) =>
        _checks is null
            ? _noChecks
            : (await _checks.ListAsync(cancellationToken)).ToDictionary(
                check => check.Id.ToString(),
                StringComparer.OrdinalIgnoreCase);

    // No zone, or one this machine does not know, is UTC.
    private static TimeZoneInfo ZoneOf(string? name) =>
        TimeZones.TryFind(name, out var zone) ? zone : TimeZoneInfo.Utc;

    // Accounts are only switched off in Veyra today; one that is gone takes its channel and follows with it.
    private async Task ForgetGonePeopleAsync(CancellationToken cancellationToken)
    {
        if (_people is null)
        {
            return;
        }

        foreach (var person in await _follows.ListPeopleAsync(cancellationToken))
        {
            if (await _people.FindAsync(person, cancellationToken) is null)
            {
                await _follows.DeletePersonAsync(person, cancellationToken);
            }
        }
    }

    private sealed record Known(DateTimeOffset At, long Version, IReadOnlyList<ChannelRoute> Routes);
}
