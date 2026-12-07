using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Routing;

/// <summary>
/// A person's own emails and the things they follow (ADR 0065). Their emails are a personal channel: an email channel
/// they own, one message per incident, with the waits and reminders of ADR 0064, sent to their account's address.
/// </summary>
/// <param name="channels">Where the personal channel is kept.</param>
/// <param name="follows">Where follows are kept.</param>
/// <param name="routing">Forgotten when either changes, so the change counts at once.</param>
/// <param name="clock">The current time, for creation and change times.</param>
/// <param name="people">
/// People's names, from Access, to name the channel; <see langword="null"/> where Access is not registered.
/// </param>
/// <param name="checks">
/// The uptime checks, which are followed by ID and seen by name; <see langword="null"/> where Uptime is not registered.
/// </param>
internal sealed class PersonalChannels(
    ChannelStore channels,
    FollowStore follows,
    ChannelRouting routing,
    TimeProvider clock,
    IPeopleAudiences? people = null,
    IUptimeHealth? checks = null)
{
    /// <summary>How long a message about a Critical waits on a personal channel, as on a new shared one.</summary>
    public const int WaitCriticalMinutes = 2;

    /// <summary>How long a message about a Warning waits on a personal channel.</summary>
    public const int WaitWarningMinutes = 5;

    /// <summary>How often a Critical incident nobody acknowledged is sent again to a person.</summary>
    public const int RemindHours = 4;

    /// <summary>A person's own emails, or the defaults before they first saved them.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Their choices.</returns>
    public async Task<PersonalChoices> GetAsync(Guid userId, CancellationToken cancellationToken) =>
        await channels.FindOwnedAsync(userId, cancellationToken) is { } owned
            ? new PersonalChoices(
                owned.Enabled,
                owned.OnlyFollowed ? NotifyAbout.Following : NotifyAbout.Everything,
                owned.SendCritical,
                owned.SendWarning,
                owned.SendResolved,
                owned.Quiet)
            : PersonalChoices.Defaults;

    /// <summary>
    /// Saves a person's own emails. The first save creates their channel; later ones change it, keeping its waits and
    /// reminders.
    /// </summary>
    /// <param name="userId">The person.</param>
    /// <param name="choices">What they chose; quiet hours carry no zone, as their account's is used.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the choices are saved.</returns>
    /// <exception cref="AlertingValidationException">They chose neither Critical nor Warning.</exception>
    public async Task SaveAsync(Guid userId, PersonalChoices choices, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(choices);

        if (!choices.SendCritical && !choices.SendWarning)
        {
            throw new AlertingValidationException(
                "Choose Critical, Warning, or both: otherwise no email is sent. To stop them, switch them off.");
        }

        if (!Enum.IsDefined(choices.About))
        {
            throw new AlertingValidationException("About is Following, for what you follow, or Everything.");
        }

        var now = clock.GetUtcNow();
        var person = people is null ? null : await people.FindAsync(userId, cancellationToken);
        var name = $"{person?.DisplayName ?? "Someone"} (My notifications)";
        var existing = await channels.FindOwnedAsync(userId, cancellationToken);
        var channel = new NotificationChannel(
            Id: existing?.Id ?? Guid.CreateVersion7(now),
            Name: name,
            Kind: ChannelKind.Email,
            Enabled: choices.Enabled,
            SendCritical: choices.SendCritical,
            SendWarning: choices.SendWarning,
            SendResolved: choices.SendResolved,
            WebhookUrlProtected: null,
            WebhookUrlHint: null,
            EmailRecipients: [],
            CreatedAt: existing?.CreatedAt ?? now,
            UpdatedAt: now,
            Send: ChannelSendMode.Incident,
            WaitCriticalMinutes: existing?.WaitCriticalMinutes ?? WaitCriticalMinutes,
            WaitWarningMinutes: existing?.WaitWarningMinutes ?? WaitWarningMinutes,
            RemindHours: existing?.RemindHours ?? RemindHours,
            OwnerUserId: userId,
            Quiet: choices.Quiet is { } quiet ? quiet with { TimeZone = null } : null,
            OnlyFollowed: choices.About == NotifyAbout.Following);

        if (existing is null)
        {
            await channels.InsertAsync(channel, cancellationToken);
        }
        else
        {
            await channels.UpdateAsync(channel, cancellationToken);
        }

        routing.Forget();
    }

    /// <summary>Lists what a person follows that they can still see.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="scope">What they see now.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The things, by kind, environment, and name, each with what a person calls it.</returns>
    public async Task<IReadOnlyList<FollowedThing>> ListFollowsAsync(
        Guid userId,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);

        var followed = await follows.ListAsync(userId, cancellationToken);
        var known = await ChecksAsync(followed, cancellationToken);

        return
        [
            .. followed
                .Where(block => Sees(scope, block, known))
                .Select(block => new FollowedThing(block, TitleOf(block, known))),
        ];
    }

    /// <summary>Follows a thing; following it again changes nothing.</summary>
    /// <param name="userId">The person.</param>
    /// <param name="block">The thing, named as its page names it.</param>
    /// <param name="scope">What they see now.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>
    /// <see langword="true"/> when it is followed; <see langword="false"/> when they cannot see it, so nobody learns
    /// what exists.
    /// </returns>
    public async Task<bool> FollowAsync(
        Guid userId,
        FollowedBlock block,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(block);
        ArgumentNullException.ThrowIfNull(scope);

        if (!Sees(scope, block, await ChecksAsync([block], cancellationToken)))
        {
            return false;
        }

        await follows.FollowAsync(userId, block, clock.GetUtcNow(), cancellationToken);
        routing.Forget();

        return true;
    }

    /// <summary>
    /// Stops following a thing; a thing not followed stays so. A thing followed once may be unfollowed even when the
    /// person can no longer see it, so nothing they follow is stuck.
    /// </summary>
    /// <param name="userId">The person.</param>
    /// <param name="block">The thing, named as it was followed.</param>
    /// <param name="scope">What they see now.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>
    /// <see langword="true"/> when it is not followed now; <see langword="false"/> when they neither follow nor see it.
    /// </returns>
    public async Task<bool> UnfollowAsync(
        Guid userId,
        FollowedBlock block,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(block);
        ArgumentNullException.ThrowIfNull(scope);

        var followed = (await follows.ListAsync(userId, cancellationToken)).Contains(block);

        if (!followed)
        {
            return Sees(scope, block, await ChecksAsync([block], cancellationToken));
        }

        await follows.UnfollowAsync(userId, block, cancellationToken);
        routing.Forget();

        return true;
    }

    // Whether the person sees the thing: a container also by its name alone, as alerts and team scopes name it; a
    // check by the name its ID stands for, and not at all when no check has that ID.
    private static bool Sees(
        ReadScope scope,
        FollowedBlock block,
        IReadOnlyDictionary<string, CheckHealth>? checks)
    {
        var environment = block.Environment.Length == 0 ? null : block.Environment;

        switch (block.Kind)
        {
            case AlertBlockKind.Check when checks is not null:
                return checks.TryGetValue(block.Name, out var check)
                    && scope.SeesBlock(AlertBlockKind.Check, check.Environment, check.Name);

            case AlertBlockKind.Container:
                var slash = block.Name.IndexOf('/', StringComparison.Ordinal);

                return scope.SeesBlock(block.Kind, environment, block.Name)
                    || (slash >= 0 && scope.SeesBlock(block.Kind, environment, block.Name[(slash + 1)..]));

            default:
                return scope.SeesBlock(block.Kind, environment, block.Name);
        }
    }

    // A follow names a check by ID, which says nothing to a person; anything else by the name its page shows.
    private static string TitleOf(FollowedBlock block, IReadOnlyDictionary<string, CheckHealth>? checks) =>
        block.Kind == AlertBlockKind.Check && checks?.GetValueOrDefault(block.Name) is { } check
            ? check.Name
            : block.Name;

    // The checks by ID, when any of the blocks is a check and Uptime is registered.
    private async Task<IReadOnlyDictionary<string, CheckHealth>?> ChecksAsync(
        IEnumerable<FollowedBlock> blocks,
        CancellationToken cancellationToken)
    {
        if (checks is null || !blocks.Any(block => block.Kind == AlertBlockKind.Check))
        {
            return null;
        }

        return (await checks.ListAsync(cancellationToken)).ToDictionary(
            check => check.Id.ToString(),
            StringComparer.OrdinalIgnoreCase);
    }
}
