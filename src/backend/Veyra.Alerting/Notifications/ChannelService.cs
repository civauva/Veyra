using MimeKit;
using Npgsql;
using Veyra.Alerting.Routing;
using Veyra.Core.Security;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Manages notification channels for administrators: checks what they enter, keeps webhook URLs encrypted, and sends
/// test messages.
/// </summary>
/// <param name="channels">Where channels are kept.</param>
/// <param name="deliveries">What channels did lately.</param>
/// <param name="urls">Encrypts webhook URLs.</param>
/// <param name="sender">Sends test messages.</param>
/// <param name="clock">The current time, for creation and change times.</param>
/// <param name="routing">
/// Who each channel is for, forgotten when a channel changes so the change counts at once (ADR 0065); none in tests of
/// channels alone.
/// </param>
/// <param name="teams">
/// The teams a channel can be for, from Access; <see langword="null"/> where Access is not registered, and then no
/// channel can be for a team.
/// </param>
internal sealed class ChannelService(
    ChannelStore channels,
    DeliveryStore deliveries,
    WebhookUrlProtector urls,
    ChannelSender sender,
    TimeProvider clock,
    ChannelRouting? routing = null,
    ITeamAudiences? teams = null)
{
    /// <summary>How many days of activity the Notifications screen shows per channel.</summary>
    public const int ActivityDays = 14;

    /// <summary>The waits, in minutes, a channel can choose before a message is sent (ADR 0064).</summary>
    public static readonly IReadOnlyList<int> WaitChoices = [0, 2, 5, 15];

    /// <summary>The reminder intervals, in hours, a channel can choose; 0 is never (ADR 0064).</summary>
    public static readonly IReadOnlyList<int> RemindChoices = [0, 1, 4, 12, 24];

    private const int _maxNameLength = 80;

    private const int _maxRecipients = 20;

    /// <summary>
    /// Lists every shared channel with what it did over the last <see cref="ActivityDays"/> days; personal channels
    /// are their owners' and are only counted (ADR 0065).
    /// </summary>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The channels by name, each with its activity.</returns>
    public async Task<IReadOnlyList<(NotificationChannel Channel, ChannelActivity Activity)>> ListAsync(
        CancellationToken cancellationToken)
    {
        var all = await channels.ListAsync(cancellationToken);
        var activity = await deliveries.GetActivityAsync(Today(), ActivityDays, cancellationToken);

        return all
            .Select(channel => (channel, activity.GetValueOrDefault(channel.Id) ?? NoActivity(channel.Id)))
            .ToList();
    }

    /// <summary>The activity of a channel that has not sent anything over the period.</summary>
    /// <param name="channelId">The channel's ID.</param>
    /// <returns>Empty days, oldest first, and no last try.</returns>
    public ChannelActivity NoActivity(Guid channelId)
    {
        var first = Today().AddDays(1 - ActivityDays);
        var days = Enumerable.Range(0, ActivityDays).Select(offset => new DayActivity(first.AddDays(offset), 0, 0));

        return new ChannelActivity(channelId, days.ToList(), null, null, null, null);
    }

    /// <summary>Counts the people whose own notifications are on (ADR 0065).</summary>
    /// <param name="cancellationToken">Cancels the count.</param>
    /// <returns>How many.</returns>
    public Task<int> CountPersonalAsync(CancellationToken cancellationToken) =>
        channels.CountPersonalOnAsync(cancellationToken);

    /// <summary>The name of a channel's team, as Access knows it now.</summary>
    /// <param name="channel">The channel.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The name; <see langword="null"/> for everyone, and for a team that is gone.</returns>
    public async Task<string?> TeamNameAsync(NotificationChannel channel, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(channel);

        return channel.TeamId is { } team && teams is not null
            ? (await teams.FindAsync(team, cancellationToken))?.Name
            : null;
    }

    private DateOnly Today() => DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);

    /// <summary>Adds a channel.</summary>
    /// <param name="input">The channel as entered.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>The stored channel.</returns>
    /// <exception cref="AlertingValidationException">The input breaks a rule.</exception>
    /// <exception cref="AlertingConflictException">Another channel has the name.</exception>
    public async Task<NotificationChannel> CreateAsync(ChannelInput input, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var channel = await BuildAsync(Guid.CreateVersion7(now), input, existing: null, now, cancellationToken);
        var stored = await SaveAsync(() => channels.InsertAsync(channel, cancellationToken));
        routing?.Forget();

        return stored;
    }

    /// <summary>Changes a channel. A webhook keeps its stored URL when the input leaves it out.</summary>
    /// <param name="id">The channel's ID.</param>
    /// <param name="input">The channel as it should be.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>The stored channel, or <see langword="null"/> when there is none with this ID.</returns>
    /// <exception cref="AlertingValidationException">The input breaks a rule.</exception>
    /// <exception cref="AlertingConflictException">Another channel has the name.</exception>
    public async Task<NotificationChannel?> UpdateAsync(
        Guid id,
        ChannelInput input,
        CancellationToken cancellationToken)
    {
        if (await SharedAsync(id, cancellationToken) is not { } existing)
        {
            return null;
        }

        var channel = await BuildAsync(id, input, existing, clock.GetUtcNow(), cancellationToken);
        var stored = await SaveAsync(async () =>
            await channels.UpdateAsync(channel, cancellationToken) ? channel : (NotificationChannel?)null);
        routing?.Forget();

        return stored;
    }

    /// <summary>Deletes a channel and its delivery history.</summary>
    /// <param name="id">The channel's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns><see langword="true"/> if the channel existed and was shared; a person's own is theirs.</returns>
    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await SharedAsync(id, cancellationToken) is null)
        {
            return false;
        }

        var deleted = await channels.DeleteAsync(id, cancellationToken);
        routing?.Forget();

        return deleted;
    }

    /// <summary>Sends a test message to a stored channel, whether it is switched on or not.</summary>
    /// <param name="id">The channel's ID.</param>
    /// <param name="cancellationToken">Cancels the try.</param>
    /// <returns>How it went, or <see langword="null"/> when there is no channel with this ID.</returns>
    public async Task<SendResult?> TestAsync(Guid id, CancellationToken cancellationToken) =>
        await SharedAsync(id, cancellationToken) is { } channel
            ? await sender.SendAsync(channel, NotificationMessages.Test(channel.Name), cancellationToken)
            : null;

    /// <summary>Sends a test message to a channel that is not saved yet, or to changes not saved yet.</summary>
    /// <param name="input">The channel as entered.</param>
    /// <param name="id">
    /// The stored channel the input changes, so a webhook can be tested with its stored URL; <see langword="null"/>
    /// for a new channel.
    /// </param>
    /// <param name="cancellationToken">Cancels the try.</param>
    /// <returns>How it went.</returns>
    /// <exception cref="AlertingValidationException">The input breaks a rule.</exception>
    public async Task<SendResult> TestDraftAsync(ChannelInput input, Guid? id, CancellationToken cancellationToken)
    {
        var existing = id is { } known ? await SharedAsync(known, cancellationToken) : null;
        var draft = await BuildAsync(
            existing?.Id ?? Guid.Empty,
            input,
            existing,
            clock.GetUtcNow(),
            cancellationToken);

        return await sender.SendAsync(draft, NotificationMessages.Test(draft.Name), cancellationToken);
    }

    // A person's own channel is changed only on their account, never by the Admin screens.
    private async Task<NotificationChannel?> SharedAsync(Guid id, CancellationToken cancellationToken) =>
        await channels.GetAsync(id, cancellationToken) is { OwnerUserId: null } channel ? channel : null;

    private async Task<NotificationChannel> BuildAsync(
        Guid id,
        ChannelInput input,
        NotificationChannel? existing,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var name = input.Name?.Trim() ?? string.Empty;

        if (name.Length == 0 || name.Length > _maxNameLength)
        {
            throw new AlertingValidationException($"Give the channel a name of 1 to {_maxNameLength} characters.");
        }

        if (!input.SendCritical && !input.SendWarning)
        {
            throw new AlertingValidationException(
                "Choose critical, warning, or both: otherwise the channel hears nothing.");
        }

        if (input.SendDigest && input.Kind != ChannelKind.Email)
        {
            throw new AlertingValidationException("Only an email channel receives the weekly digest.");
        }

        CheckSending(input);
        var team = await TeamAsync(input.Audience?.Team, existing, cancellationToken);
        var areas = ChannelChoices.Areas(input.Areas);
        var quiet = ChannelChoices.Quiet(input.QuietHours, shared: true);

        var channel = new NotificationChannel(
            Id: id,
            Name: name,
            Kind: input.Kind,
            Enabled: input.Enabled,
            SendCritical: input.SendCritical,
            SendWarning: input.SendWarning,
            SendResolved: input.SendResolved,
            WebhookUrlProtected: null,
            WebhookUrlHint: null,
            EmailRecipients: null,
            CreatedAt: existing?.CreatedAt ?? now,
            UpdatedAt: now,
            SendDigest: input.SendDigest,
            Send: input.Send,
            WaitCriticalMinutes: input.WaitCriticalMinutes,
            WaitWarningMinutes: input.WaitWarningMinutes,
            RemindHours: input.RemindHours,
            TeamId: team,
            Areas: areas,
            Quiet: quiet);

        return input.Kind switch
        {
            ChannelKind.Webhook => WithWebhook(channel, input.WebhookUrl, existing),
            ChannelKind.Email => channel with { EmailRecipients = Recipients(input.EmailRecipients) },
            _ => throw new AlertingValidationException("A channel is a webhook or an email."),
        };
    }

    // A channel for a team names one Access knows now; one already for a team that was deleted may keep it, so an Admin
    // can change its other choices before choosing again.
    private async Task<Guid?> TeamAsync(
        Guid? team,
        NotificationChannel? existing,
        CancellationToken cancellationToken)
    {
        if (team is not { } id)
        {
            return null;
        }

        if (existing?.TeamId == id)
        {
            return id;
        }

        if (teams is null || await teams.FindAsync(id, cancellationToken) is null)
        {
            throw new AlertingValidationException("No team has this ID. Choose a team, or everyone.");
        }

        return id;
    }

    // The choices of ADR 0064, which the database checks too: a few waits and intervals people can tell apart.
    private static void CheckSending(ChannelInput input)
    {
        if (!Enum.IsDefined(input.Send))
        {
            throw new AlertingValidationException("Send is incident, for one message per incident, or alert.");
        }

        if (!WaitChoices.Contains(input.WaitCriticalMinutes))
        {
            throw new AlertingValidationException("Wait 0, 2, 5, or 15 minutes before sending a Critical.");
        }

        if (!WaitChoices.Contains(input.WaitWarningMinutes))
        {
            throw new AlertingValidationException("Wait 0, 2, 5, or 15 minutes before sending a Warning.");
        }

        if (!RemindChoices.Contains(input.RemindHours))
        {
            throw new AlertingValidationException("Remind never (0), or every 1, 4, 12, or 24 hours.");
        }

        if (input.Send == ChannelSendMode.Alert && input.RemindHours != 0)
        {
            throw new AlertingValidationException(
                "A channel told of every alert gets no reminders: reminders are about incidents. Set remind to 0.");
        }
    }

    private NotificationChannel WithWebhook(NotificationChannel channel, string? url, NotificationChannel? existing)
    {
        // Changing a webhook without retyping its URL keeps the stored one; the screen never sees it again.
        if (string.IsNullOrWhiteSpace(url) && existing is { Kind: ChannelKind.Webhook, WebhookUrlProtected: { } kept })
        {
            return channel with { WebhookUrlProtected = kept, WebhookUrlHint = existing.WebhookUrlHint };
        }

        var parsed = WebhookUrls.Parse(url);

        return channel with { WebhookUrlProtected = urls.Protect(parsed), WebhookUrlHint = WebhookUrls.Hint(parsed) };
    }

    private static string[] Recipients(IReadOnlyList<string>? entered)
    {
        var addresses = (entered ?? [])
            .Select(entry => entry?.Trim() ?? string.Empty)
            .Where(entry => entry.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        if (addresses.Length == 0 || addresses.Length > _maxRecipients)
        {
            throw new AlertingValidationException($"Enter 1 to {_maxRecipients} email addresses.");
        }

        foreach (var address in addresses)
        {
            // Only bare addresses: a display name or a second address in one entry would be stored as typed.
            var valid = MailboxAddress.TryParse(address, out var mailbox)
                && mailbox.Address == address
                && address.Contains('@', StringComparison.Ordinal);

            if (!valid)
            {
                throw new AlertingValidationException($"\"{address}\" is not an email address.");
            }
        }

        return addresses;
    }

    private static async Task<T> SaveAsync<T>(Func<Task<T>> save)
    {
        try
        {
            return await save();
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            throw new AlertingConflictException("Another channel already has this name.", exception);
        }
    }
}
