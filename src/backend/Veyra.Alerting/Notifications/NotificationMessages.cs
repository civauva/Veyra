using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.MetricRules;
using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// Words the notifications. One place for the text, so a webhook, an email, and a test say the same thing, in words
/// that fit each rule: "payments-gateway logs 6.2% errors", "disk / on web-01 is full in 9 days".
/// </summary>
internal static class NotificationMessages
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    /// <summary>Builds the message about one alert event.</summary>
    /// <param name="alertEvent">What changed.</param>
    /// <param name="alert">The alert as it is now.</param>
    /// <param name="publicUrl">
    /// Veyra's public address, for the link to the alert; <see langword="null"/> for none.
    /// </param>
    /// <param name="incident">
    /// The incident the alert belongs to, by its ID and number, so the message links it (ADR 0026); null for none.
    /// </param>
    /// <param name="firstNotice">
    /// Whether this is the first the channels hear of the alert, as when it climbs from advice, which is never sent
    /// (ADR 0061): the message then says what opened, as for an alert that opens at its level.
    /// </param>
    /// <param name="names">
    /// The display names (ADR 0072), which the words use; the document keeps the names in telemetry. None when left out.
    /// </param>
    /// <returns>The message.</returns>
    public static NotificationMessage For(
        AlertEvent alertEvent,
        AlertState alert,
        Uri? publicUrl,
        (Guid Id, long Number)? incident = null,
        bool firstNotice = false,
        ThingNames? names = null)
    {
        ArgumentNullException.ThrowIfNull(alertEvent);
        ArgumentNullException.ThrowIfNull(alert);

        var where = alert.Environment is null ? string.Empty : $" ({alert.Environment})";

        // Advice is never sent, but an alert that eased to advice resolves at advice; its channels heard of it as a
        // warning at least, and the document's severity is warning or critical (ADR 0061).
        var severity = SeverityName(
            alertEvent.Severity < AlertSeverity.Warning ? AlertSeverity.Warning : alertEvent.Severity);
        var state = $"{Headline(alert, alertEvent.Value)}{where}";
        var lasted = Duration(alertEvent.At - alert.OpenedAt);

        var kind = firstNotice && alertEvent.Kind == AlertEventKind.Escalated ? AlertEventKind.Opened : alertEvent.Kind;
        var (name, text) = kind switch
        {
            AlertEventKind.Opened => ("opened", $"{Capitalise(severity)}: {state}"),
            AlertEventKind.Escalated => ("escalated", $"Now {severity}: {state}"),
            AlertEventKind.Eased => ("eased", $"Now {severity}: {state}"),
            _ => (
                "resolved",
                $"Resolved: {Recovery(alert, alertEvent.Value)}{where} after {lasted}"),
        };

        var notice = AlertNoticeOf(alert, alertEvent.Value, severity, publicUrl);

        // The alert keeps its own link, so receivers written before incidents keep working.
        var grouped = incident is { } member
            ? new IncidentLink(
                member.Id,
                IncidentState.KeyOf(member.Number),
                publicUrl is null ? null : new Uri(publicUrl, $"incidents/{member.Id}"))
            : null;

        return new NotificationMessage(name, Speak(text, [alert.Subject], names), notice, grouped);
    }

    /// <summary>
    /// Builds a message about an incident to one channel (ADR 0064), from the incident as it is now: its title, level,
    /// state, who acknowledged it, its alerts, and the links to open, acknowledge, and ignore it.
    /// </summary>
    /// <param name="notice">What the message tells.</param>
    /// <param name="incident">The incident with its alerts, as it is when the message is sent.</param>
    /// <param name="channelId">The channel, whose messages about the incident are one email thread.</param>
    /// <param name="deliveryId">The delivery, which makes a later message's <c>Message-ID</c> its own.</param>
    /// <param name="publicUrl">Veyra's public address, for the links; <see langword="null"/> for none.</param>
    /// <param name="now">The current time, for how long nobody acknowledged it.</param>
    /// <param name="names">
    /// The display names (ADR 0072), which the words and the title use; the alerts keep the names in telemetry. None when
    /// left out.
    /// </param>
    /// <returns>The message.</returns>
    public static IncidentMessage ForIncident(
        IncidentNotice notice,
        IncidentSnapshot incident,
        Guid channelId,
        long deliveryId,
        Uri? publicUrl,
        DateTimeOffset now,
        ThingNames? names = null)
    {
        ArgumentNullException.ThrowIfNull(incident);

        // The stored titles were worded with the names in telemetry; people read them with their display names.
        var subjects = incident.Alerts.Select(alert => alert.Subject).ToList();
        string Spoken(string text) => Speak(text, subjects, names);
        var current = incident.Incident with
        {
            Title = Spoken(incident.Incident.Title),
            FirstTitle = incident.Incident.FirstTitle is { } firstTitle ? Spoken(firstTitle) : null,
        };
        var open = incident.Alerts.Where(alert => alert.ResolvedAt is null).ToList();
        var listed = open.Count > 0 ? open : incident.Alerts;
        var level = SeverityName(AtLeastWarning(current.Severity));
        var key = current.Key;
        var where = current.Environment is null ? string.Empty : $" ({current.Environment})";
        var more = listed.Count > 1 ? $", and {listed.Count - 1} more" : string.Empty;
        var what = $"{key} {current.Title}{more}{where}";
        var lasted = (current.ResolvedAt ?? now) - current.OpenedAt;

        var (name, text, opening) = notice switch
        {
            IncidentNotice.Opened => ("opened", $"{Capitalise(level)}: {what}", $"Opened as {Capitalise(level)}"),
            IncidentNotice.Worsened => ("worsened", $"Now {level}: {what}", $"Now {Capitalise(level)}"),
            IncidentNotice.Reminder => (
                "reminder",
                $"Still {level}: {what}",
                $"Reminder: still {Capitalise(level)}, nobody acknowledged it for {Spelled(now - current.OpenedAt)}"),
            IncidentNotice.Acknowledged => (
                "acknowledged",
                $"Acknowledged by {current.AcknowledgedByName ?? "someone"}: {what}",
                $"Acknowledged by {current.AcknowledgedByName ?? "someone"}"),
            _ => (
                "resolved",
                $"Resolved: {key} {current.Title}{where} after {Duration(lasted)}",
                $"Resolved after {Spelled(lasted)}"),
        };

        var page = publicUrl is null ? null : new Uri(publicUrl, $"incidents/{current.Id}");
        var document = new IncidentDocument(
            current.Id,
            key,
            current.Title,
            level,
            IncidentStates.NameOf(current.Status),
            current.Environment,
            current.OpenedAt,
            current.AcknowledgedByName,
            current.ResolvedAt,
            page,
            page is null ? null : new Uri(page + "?act=acknowledge"),
            page is null ? null : new Uri(page + "?act=ignore"));

        // One thread per incident and channel: the opened message's ID is known before it is sent, so every later one
        // can point at it even when it was sent by another Veyra instance.
        var host = publicUrl?.Host is { Length: > 0 } named ? named : "veyra";
        var thread = $"incident-{current.Id}-{channelId}@{host}";
        var own = string.Create(CultureInfo.InvariantCulture, $"incident-{current.Id}-{channelId}-{deliveryId}@{host}");
        var email = new IncidentEmail(
            EmailSender.SubjectPrefix + $"{key}: {current.FirstTitle ?? current.Title}",
            opening,
            [
                .. listed.Select(alert => alert.ResolvedAt is null
                    ? Spoken($"{Capitalise(SeverityName(AtLeastWarning(alert.Severity)))}: {Headline(alert)}")
                    : Spoken($"Ended: {Recovery(alert, alert.Value)}")),
            ],
            notice == IncidentNotice.Opened ? thread : own,
            notice == IncidentNotice.Opened ? null : thread);

        var alerts = listed
            .Select(alert => AlertNoticeOf(alert, alert.Value, SeverityName(AtLeastWarning(alert.Severity)), publicUrl))
            .ToList();

        return new IncidentMessage("incident." + name, text, document, alerts, email);
    }

    /// <summary>
    /// Whether a claimed message about an incident is still needed, now that it is to be sent (ADR 0064): an opened,
    /// worsened, or reminder message of an incident that resolved since is not, and neither is a reminder of one that
    /// someone acknowledged. Pure.
    /// </summary>
    /// <param name="notice">What the message tells.</param>
    /// <param name="status">Where the incident stands now.</param>
    /// <returns>Why it is skipped, or <see langword="null"/> to send it.</returns>
    public static string? SkipReason(IncidentNotice notice, IncidentStatus status) => (notice, status) switch
    {
        (IncidentNotice.Opened or IncidentNotice.Worsened or IncidentNotice.Reminder, IncidentStatus.Resolved) =>
            IncidentOutbox.Resolved,
        (IncidentNotice.Reminder, IncidentStatus.Acknowledged) => IncidentOutbox.Acknowledged,
        _ => null,
    };

    /// <summary>Serialises a message about an incident as the JSON document webhooks receive.</summary>
    /// <param name="message">The message.</param>
    /// <returns>The JSON, with camel-case names.</returns>
    public static string ToJson(IncidentMessage message) => JsonSerializer.Serialize(message, _json);

    /// <summary>
    /// Writes a message about an incident as a plain-text email body: what is new first, then the incident, its
    /// alerts, and the links.
    /// </summary>
    /// <param name="message">The message.</param>
    /// <param name="channelName">
    /// The channel's name, so readers know where the email came from; <see langword="null"/> for a person's own
    /// channel.
    /// </param>
    /// <returns>The body.</returns>
    public static string ToEmailBody(IncidentMessage message, string? channelName)
    {
        ArgumentNullException.ThrowIfNull(message);

        var incident = message.Incident;
        var body = new StringBuilder(message.Email.Opening).Append("\n\n").Append(message.Text).Append("\n\n");

        Line(body, "Incident:", incident.Key);
        Line(body, "Level:", Capitalise(incident.Severity));
        Line(body, "State:", incident.State);
        Line(body, "Environment:", incident.Environment ?? "none named");
        Line(body, "Opened:", Time(incident.OpenedAt));

        if (incident.AcknowledgedBy is { } acknowledgedBy)
        {
            Line(body, "Acknowledged:", acknowledgedBy);
        }

        if (incident.ResolvedAt is { } resolvedAt)
        {
            Line(body, "Resolved:", Time(resolvedAt));
        }

        body.Append(CultureInfo.InvariantCulture, $"\nAlerts ({message.Alerts.Count}):\n");

        foreach (var (alert, line) in message.Alerts.Zip(message.Email.AlertLines))
        {
            body.Append(CultureInfo.InvariantCulture, $"- {line}\n");

            if (alert.Url is { } url)
            {
                body.Append(CultureInfo.InvariantCulture, $"  {url}\n");
            }
        }

        if (incident.Url is { } page)
        {
            body.Append('\n');
            Link(body, "Open:", page);
            Link(body, "Acknowledge:", incident.AcknowledgeUrl);
            Link(body, "Ignore 1 hour:", incident.IgnoreUrl);
        }

        body.Append('\n').Append(Footer(channelName));

        return body.ToString();
    }

    /// <summary>Builds the message an administrator sends to check a channel.</summary>
    /// <param name="channelName">The channel's name.</param>
    /// <returns>The message, with no alert.</returns>
    public static NotificationMessage Test(string channelName) =>
        new("test", $"Test from Veyra: notifications to {channelName} work.", null);

    /// <summary>Serialises a message as the JSON document webhooks receive.</summary>
    /// <param name="message">The message.</param>
    /// <returns>The JSON, with camel-case names.</returns>
    public static string ToJson(NotificationMessage message) => JsonSerializer.Serialize(message, _json);

    /// <summary>Writes a message as a plain-text email body.</summary>
    /// <param name="message">The message.</param>
    /// <param name="channelName">
    /// The channel's name, so readers know where the email came from; <see langword="null"/> for a person's own
    /// channel.
    /// </param>
    /// <returns>The body.</returns>
    public static string ToEmailBody(NotificationMessage message, string? channelName)
    {
        ArgumentNullException.ThrowIfNull(message);

        var body = new StringBuilder(message.Text).Append("\n\n");

        if (message.Alert is { } alert)
        {
            var (blockLabel, partLabel) = alert.Block.Kind switch
            {
                "host" => ("Host:", "Disk:"),
                "database" => (
                    "Server:",
                    alert.Rule == AlertRules.DatabaseAgentJob
                        ? "Job:"
                        : RuleCatalog.Find(alert.Rule)?.PartLabel ?? "Database:"),
                "container" => ("Container:", "Host:"),
                _ when alert.Rule == AlertRules.JobFailed => ("Service:", "Job:"),
                _ => ("Service:", "Part:"),
            };
            var blockName = alert.Block.Kind == "database" ? Server(alert.Block.Name) : alert.Block.Name;
            Line(body, blockLabel, blockName);

            if (alert.Block.Part is { } part)
            {
                Line(body, partLabel, part);
            }

            Line(body, "Environment:", alert.Environment ?? "none named");
            Measurement(body, alert);
            Line(body, "Peak:", Measure(alert.Rule, alert.Peak));
            Line(body, "Opened:", Time(alert.OpenedAt));

            if (alert.ResolvedAt is { } resolvedAt)
            {
                Line(body, "Resolved:", Time(resolvedAt));
            }

            if (message.Incident is { } incident)
            {
                Line(body, "Incident:", incident.Url is { } link ? $"{incident.Key} {link}" : incident.Key);
            }

            if (alert.Url is { } url)
            {
                Line(body, "Details:", url.ToString());
            }

            body.Append('\n');
        }

        body.Append(Footer(channelName));

        return body.ToString();
    }

    // Where an email came from and who changes what it receives: Administrators for a shared channel, the reader for
    // their own (ADR 0065).
    private static string Footer(string? channelName) => channelName is null
        ? "Sent by Veyra to you, because you turned on your notifications. "
            + "Change what you receive under Account, Notifications.\n"
        : $"Sent by Veyra to the channel \"{channelName}\". "
            + "Administrators choose what it receives on the Notifications screen.\n";

    /// <summary>Formats a ratio as a percentage with at most one decimal, for example <c>6.2%</c>.</summary>
    /// <param name="ratio">The ratio from 0 to 1.</param>
    /// <returns>The percentage.</returns>
    public static string Percent(double ratio) =>
        (ratio * 100).ToString("0.#", CultureInfo.InvariantCulture) + "%";

    /// <summary>Formats a measurement in its rule's unit: <c>6.2%</c>, <c>9 days</c>, or <c>420 ms</c>.</summary>
    /// <param name="rule">The rule.</param>
    /// <param name="value">The measurement.</param>
    /// <returns>The text.</returns>
    public static string Measure(string rule, double value) => rule switch
    {
        AlertRules.DiskFilling => Days(value),
        AlertRules.LatencyP95 => Seconds(value),
        AlertRules.ContainerRestarts => Count(value, "restart"),
        AlertRules.DatabaseBlocking => Count(value, "session"),
        AlertRules.DatabaseDeadlocks => Count(value, "deadlock"),
        AlertRules.DatabaseLongQuery or AlertRules.DatabaseBackupAge => Duration(TimeSpan.FromSeconds(value)),
        AlertRules.DatabaseAgentJob => value >= 1 ? "failed" : "succeeded",
        AlertRules.AgentLoss => Count(value, "time"),
        AlertRules.AgentOutdated => Count(value, "release") + " behind",
        AlertRules.NotReporting => Count(value, "minute"),
        AlertRules.UptimeDown => Duration(TimeSpan.FromSeconds(value)),
        AlertRules.CertificateExpiry => Days(value),
        AlertRules.NPlusOne => Count(value, "call") + " in one request",
        AlertRules.NewIssue => value >= 2 ? "came back" : "new",
        AlertRules.JobFailed => value >= 1 ? "failed" : "succeeded",
        _ when LogRuleIds.IsLogRule(rule) => Count(value, "line"),
        _ when RuleCatalog.Find(rule) is { } catalog => CatalogWords.Value(catalog, value),
        _ => Percent(value),
    };

    /// <summary>
    /// Names a database server the way people say it: <c>SQL Server sql-prod-01</c> from
    /// <c>microsoft.sql_server sql-prod-01</c>.
    /// </summary>
    /// <param name="block">The server's block name: its engine and server.</param>
    /// <returns>The words.</returns>
    public static string Server(string block)
    {
        ArgumentNullException.ThrowIfNull(block);

        var parts = block.Split(' ', 2);
        var engine = parts[0] switch
        {
            "microsoft.sql_server" => "SQL Server",
            "postgresql" => "PostgreSQL",
            _ => parts[0],
        };

        return parts.Length == 2 ? $"{engine} {parts[1]}" : engine;
    }

    /// <summary>
    /// Words about things with their display names (ADR 0072, VEY-256): each subject's name, as the words spell it, is
    /// replaced by its display name, wherever it stands as a whole name, not inside another, longer one. Words are built
    /// with the names in telemetry, and incident titles are stored so; this is how people read them.
    /// </summary>
    /// <param name="text">The words.</param>
    /// <param name="subjects">What the words are about.</param>
    /// <param name="names">The display names; <see langword="null"/> or empty leaves the words as they are.</param>
    /// <returns>The words with the display names.</returns>
    public static string Speak(string text, IEnumerable<AlertSubject> subjects, ThingNames? names)
    {
        ArgumentNullException.ThrowIfNull(text);
        ArgumentNullException.ThrowIfNull(subjects);

        if (names is null || names.IsEmpty)
        {
            return text;
        }

        var swaps = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var subject in subjects)
        {
            switch (subject.Kind)
            {
                case AlertBlockKind.Database when names.Of(subject.Kind, subject.Name) is { } server:
                    swaps.TryAdd(Server(subject.Name), server);
                    break;
                case AlertBlockKind.Container:
                    if (subject.Part is { } host)
                    {
                        if (names.Of(subject.Kind, $"{host}/{subject.Name}") is { } container)
                        {
                            swaps.TryAdd($"Container {subject.Name}", container);
                        }

                        if (names.Of(AlertBlockKind.Host, host) is { } machine)
                        {
                            swaps.TryAdd(host, machine);
                        }
                    }

                    break;
                case AlertBlockKind.Service or AlertBlockKind.Host when names.Of(subject.Kind, subject.Name) is { } shown:
                    swaps.TryAdd(subject.Name, shown);
                    break;
            }
        }

        // The longest first, so a server's whole name goes before a shorter name inside it.
        foreach (var (spelled, shown) in swaps.OrderByDescending(pair => pair.Key.Length))
        {
            text = Regex.Replace(
                text,
                $@"(?<![\w.-]){Regex.Escape(spelled)}(?![\w-]|\.\w)",
                shown.Replace("$", "$", StringComparison.Ordinal),
                RegexOptions.CultureInvariant,
                TimeSpan.FromMilliseconds(100));
        }

        return text;
    }

    /// <summary>
    /// Names what stopped reporting (VEY-249): a database server as "SQL Server sql01", a host by its name.
    /// </summary>
    /// <param name="subject">The alert's subject.</param>
    /// <returns>The words.</returns>
    private static string Reporter(AlertSubject subject) =>
        subject.Kind == AlertBlockKind.Database ? Server(subject.Name) : subject.Name;

    /// <summary>
    /// What is wrong, in a few words, at the alert's latest measurement: "orders logs 6.2% errors". An incident is
    /// titled with it (ADR 0026), so its title reads as its notifications do.
    /// </summary>
    /// <param name="alert">The alert.</param>
    /// <returns>The headline, without the environment.</returns>
    public static string Headline(AlertState alert)
    {
        ArgumentNullException.ThrowIfNull(alert);

        return Headline(alert, alert.Value);
    }

    // What is wrong, in a few words.
    private static string Headline(AlertState alert, double value) => alert.Rule switch
    {
        AlertRules.DiskSpace => $"{Disk(alert.Subject)} is {Percent(value)} full",
        AlertRules.DiskFilling => $"{Disk(alert.Subject)} is full in {Days(value)}",
        AlertRules.LatencyP95 => $"{alert.Subject.Name} answers slowly, p95 {Seconds(value)}",
        AlertRules.ContainerRestarts =>
            $"{Container(alert.Subject)} restarted {Count(value, "time")} in 15 minutes",
        AlertRules.ContainerMemory => $"{Container(alert.Subject)} uses {Percent(value)} of its memory limit",
        AlertRules.DatabaseBlocking =>
            $"{Server(alert.Subject.Name)}: {Count(value, "session")} blocked for 5 min",
        AlertRules.DatabaseDeadlocks =>
            $"{Server(alert.Subject.Name)}: {Count(value, "deadlock")} in 15 min",
        AlertRules.DatabaseLongQuery =>
            $"{Server(alert.Subject.Name)}: a query in {alert.Subject.Part} has run for {Measure(alert.Rule, value)}",
        AlertRules.DatabaseBackupAge =>
            $"{Server(alert.Subject.Name)}: {alert.Subject.Part} has no backup for {Measure(alert.Rule, value)}",
        AlertRules.DatabaseAgentJob =>
            $"{Server(alert.Subject.Name)}: SQL Agent job {alert.Subject.Part} failed",
        AlertRules.DatabaseConnections =>
            $"{Server(alert.Subject.Name)}: connections at {Percent(value)} of the maximum",
        AlertRules.DatabaseWraparound =>
            $"{Server(alert.Subject.Name)}: {alert.Subject.Part} is at {Percent(value)} of transaction ID wraparound",
        AlertRules.AgentLoss => $"The Veyra agent on {alert.Subject.Name} is losing telemetry",
        AlertRules.AgentOutdated => $"The Veyra agent on {alert.Subject.Name} is outdated",
        AlertRules.NotReporting => $"{Reporter(alert.Subject)} stopped reporting",
        AlertRules.UptimeDown => value >= 60
            ? $"{alert.Subject.Name} is down, for {Duration(TimeSpan.FromSeconds(value))}"
            : $"{alert.Subject.Name} is down",
        AlertRules.CertificateExpiry => value < 0
            ? $"The certificate of {alert.Subject.Name} has expired"
            : $"The certificate of {alert.Subject.Name} expires in {Days(value)}",
        AlertRules.NPlusOne =>
            $"{alert.Subject.Name} runs one query {Count(value, "time")} in a request: {alert.Subject.Part}",
        AlertRules.NewIssue => value >= 2
            ? $"{alert.Subject.Name}: issue {alert.Subject.Part} came back after it was resolved"
            : $"{alert.Subject.Name}: a new issue, {alert.Subject.Part}",
        AlertRules.JobFailed => $"{alert.Subject.Name}: job {alert.Subject.Part} failed",
        _ when LogRuleIds.IsLogRule(alert.Rule) =>
            $"{LogRuleName(alert.Rule)}: {LogLines(alert.Rule, value, alert.Window, alert.Threshold)}",
        _ when RuleCatalog.Find(alert.Rule) is { } catalog => CatalogWords.Fill(
            catalog.Headline,
            Server(alert.Subject.Name),
            alert.Subject.Part,
            CatalogWords.Value(catalog, value)),
        _ => $"{alert.Subject.Name} logs {Percent(value)} errors",
    };

    // Where it stands now that it resolved.
    private static string Recovery(AlertState alert, double value) => alert.Rule switch
    {
        AlertRules.DiskSpace => $"{Disk(alert.Subject)} is back to {Percent(value)} full",
        AlertRules.DiskFilling when value >= DiskFillingRule.NotFilling =>
            $"{Disk(alert.Subject)} is no longer filling",
        AlertRules.DiskFilling => $"{Disk(alert.Subject)} is full in {Days(value)} again",
        AlertRules.LatencyP95 => $"{alert.Subject.Name} is back to p95 {Seconds(value)}",
        AlertRules.ContainerRestarts => $"{Container(alert.Subject)} had no restart for 15 minutes",
        AlertRules.ContainerMemory =>
            $"{Container(alert.Subject)} is back to {Percent(value)} of its memory limit",
        AlertRules.DatabaseBlocking => $"{Server(alert.Subject.Name)} has no blocked sessions",
        AlertRules.DatabaseDeadlocks => $"{Server(alert.Subject.Name)} had no deadlock for 30 min",
        AlertRules.DatabaseLongQuery =>
            $"{Server(alert.Subject.Name)}: the long query in {alert.Subject.Part} ended",
        AlertRules.DatabaseBackupAge =>
            $"{Server(alert.Subject.Name)}: {alert.Subject.Part} has a new backup",
        AlertRules.DatabaseAgentJob =>
            $"{Server(alert.Subject.Name)}: SQL Agent job {alert.Subject.Part} succeeded",
        AlertRules.DatabaseConnections =>
            $"{Server(alert.Subject.Name)}: connections are back to {Percent(value)} of the maximum",
        AlertRules.DatabaseWraparound =>
            $"{Server(alert.Subject.Name)}: {alert.Subject.Part} is back to {Percent(value)} of transaction ID "
            + "wraparound",
        AlertRules.AgentOutdated => $"The Veyra agent on {alert.Subject.Name} is updated, or removed",
        AlertRules.NotReporting => $"{Reporter(alert.Subject)} reports again",
        AlertRules.AgentLoss => $"The Veyra agent on {alert.Subject.Name} has lost nothing for 10 min",
        AlertRules.UptimeDown => value >= 60
            ? $"{alert.Subject.Name} is up again after {Duration(TimeSpan.FromSeconds(value))} down"
            : $"{alert.Subject.Name} is up again",
        AlertRules.CertificateExpiry => $"The certificate of {alert.Subject.Name} is renewed, or no longer checked",
        AlertRules.NPlusOne => $"{alert.Subject.Name} no longer repeats the query: {alert.Subject.Part}",
        AlertRules.NewIssue => $"{alert.Subject.Name}: issue {alert.Subject.Part} is resolved, ignored, or a day old",
        AlertRules.JobFailed => value >= 1
            ? $"{alert.Subject.Name}: job {alert.Subject.Part} had no run in 30 days"
            : $"{alert.Subject.Name}: job {alert.Subject.Part} succeeded again",
        _ when LogRuleIds.IsLogRule(alert.Rule) =>
            $"{LogRuleName(alert.Rule)}: back to {Count(value, "line")} in {Minutes(alert.Window)}",
        _ when RuleCatalog.Find(alert.Rule) is { } catalog => CatalogWords.Fill(
            catalog.Recovery,
            Server(alert.Subject.Name),
            alert.Subject.Part,
            CatalogWords.Value(catalog, value)),
        _ => $"{alert.Subject.Name} is back to {Percent(value)} errors",
    };

    // The alert object of a document, at a measurement and a level as receivers read them.
    private static AlertNotice AlertNoticeOf(AlertState alert, double value, string severity, Uri? publicUrl)
    {
        var subject = alert.Subject;

        return new AlertNotice(
            Id: alert.Id,
            Rule: alert.Rule,
            Severity: severity,
            Service: subject.Kind == AlertBlockKind.Service ? subject.Name : null,
            Block: new BlockNotice(subject.KindName, subject.Name, subject.Part),
            Environment: alert.Environment,
            Unit: Unit(alert.Rule),
            Value: value,
            Threshold: alert.Threshold,
            Peak: alert.Peak,
            WindowSeconds: (int)alert.Window.TotalSeconds,
            OpenedAt: alert.OpenedAt,
            ResolvedAt: alert.ResolvedAt,
            Url: publicUrl is null ? null : new Uri(publicUrl, $"alerts/{alert.Id}"));
    }

    // An alert of an incident may have eased to advice while it is open; receivers know only warning and critical.
    private static AlertSeverity AtLeastWarning(AlertSeverity severity) =>
        severity < AlertSeverity.Warning ? AlertSeverity.Warning : severity;

    // Lengths in words for the first line of an email: "38 minutes", "4 hours", "1 hour 5 minutes", "2 days 3 hours".
    private static string Spelled(TimeSpan span)
    {
        static string Unit(int count, string noun) => count == 1 ? $"1 {noun}" : $"{count} {noun}s";

        if (span.TotalDays >= 1)
        {
            var days = Unit((int)span.TotalDays, "day");

            return span.Hours == 0 ? days : $"{days} {Unit(span.Hours, "hour")}";
        }

        if (span.TotalHours >= 1)
        {
            var hours = Unit((int)span.TotalHours, "hour");

            return span.Minutes == 0 ? hours : $"{hours} {Unit(span.Minutes, "minute")}";
        }

        return Unit(Math.Max(1, (int)Math.Round(span.TotalMinutes)), "minute");
    }

    // The links of an incident message, wider than the facts so "Ignore 1 hour:" keeps a space before its link.
    private static void Link(StringBuilder body, string label, Uri? url)
    {
        if (url is not null)
        {
            body.Append(label.PadRight(16)).Append(url).Append('\n');
        }
    }

    private static void Measurement(StringBuilder body, AlertNotice alert)
    {
        var window = Duration(TimeSpan.FromSeconds(alert.WindowSeconds));
        var from = $"{alert.Severity} from {Measure(alert.Rule, alert.Threshold)}";

        switch (alert.Rule)
        {
            case AlertRules.DiskSpace:
                Line(body, "In use:", $"{Percent(alert.Value)} ({from})");
                break;
            case AlertRules.DiskFilling:
                var full = alert.Value >= DiskFillingRule.NotFilling
                    ? "not filling"
                    : $"{Days(alert.Value)} at the pace of the last day";
                Line(body, "Full in:", $"{full} ({alert.Severity} within {Days(alert.Threshold)})");
                break;
            case AlertRules.LatencyP95:
                Line(body, "Latency:", $"p95 {Seconds(alert.Value)} over {window} ({from})");
                break;
            case AlertRules.ContainerRestarts:
                Line(body, "Restarts:", $"{Measure(alert.Rule, alert.Value)} in {window} ({from})");
                break;
            case AlertRules.ContainerMemory:
                Line(body, "Memory:", $"{Percent(alert.Value)} of its limit ({from})");
                break;
            case AlertRules.DatabaseBlocking:
                Line(body, "Blocked:", $"{Measure(alert.Rule, alert.Value)} throughout {window} ({from})");
                break;
            case AlertRules.DatabaseDeadlocks:
                Line(body, "Deadlocks:", $"{Measure(alert.Rule, alert.Value)} in {window} ({from})");
                break;
            case AlertRules.DatabaseLongQuery:
                Line(body, "Running for:", $"{Measure(alert.Rule, alert.Value)} ({from})");
                break;
            case AlertRules.DatabaseBackupAge:
                Line(body, "Last backup:", $"{Measure(alert.Rule, alert.Value)} ago ({from})");
                break;
            case AlertRules.DatabaseAgentJob or AlertRules.JobFailed:
                Line(body, "Last run:", Measure(alert.Rule, alert.Value));
                break;
            case AlertRules.DatabaseConnections:
                Line(body, "Connections:", $"{Percent(alert.Value)} of the maximum ({from})");
                break;
            case AlertRules.DatabaseWraparound:
                Line(body, "Wraparound:", $"{Percent(alert.Value)} of the transaction ID limit ({from})");
                break;
            case AlertRules.AgentLoss:
                Line(body, "Lost:", $"{Measure(alert.Rule, alert.Value)} in {window}");
                break;
            case AlertRules.AgentOutdated:
                Line(body, "Version:", Measure(alert.Rule, alert.Value));
                break;
            case AlertRules.NotReporting:
                Line(body, "Silent for:", Measure(alert.Rule, alert.Value));
                break;
            case AlertRules.UptimeDown:
                Line(body, "Down for:", Measure(alert.Rule, alert.Value));
                break;
            case AlertRules.CertificateExpiry:
                Line(
                    body,
                    "Expires in:",
                    $"{Measure(alert.Rule, alert.Value)} ({alert.Severity} within {Days(alert.Threshold)})");
                break;
            case AlertRules.NPlusOne:
                Line(body, "Route and query:", alert.Block.Part ?? string.Empty);
                Line(
                    body,
                    "Repeats:",
                    $"{Measure(alert.Rule, alert.Value)}, the most in the newest requests of {window}");
                break;
            case AlertRules.NewIssue:
                Line(body, "Issue:", $"{alert.Block.Part}, {Measure(alert.Rule, alert.Value)}");
                break;
            case var rule when LogRuleTitles.Find(rule) is { } log:
                Line(
                    body,
                    "Lines:",
                    $"{LogLines(rule, alert.Value, TimeSpan.FromSeconds(alert.WindowSeconds), alert.Threshold)} "
                    + $"({alert.Severity})");
                Line(body, "Query:", log.Query);
                Line(body, "Means:", log.Meaning);
                Line(body, "Fix:", log.Fix);
                break;
            case var rule when RuleCatalog.Find(rule) is { } catalog:
                Line(body, catalog.MeasurementLabel, $"{Measure(alert.Rule, alert.Value)} ({from})");
                break;
            default:
                Line(body, "Error rate:", $"{Percent(alert.Value)} of records over {window} ({from})");
                break;
        }
    }

    private static string Unit(string rule) => rule switch
    {
        AlertRules.DiskFilling => "days",
        AlertRules.LatencyP95 or AlertRules.DatabaseLongQuery or AlertRules.DatabaseBackupAge => "seconds",
        AlertRules.ContainerRestarts => "restarts",
        AlertRules.DatabaseBlocking => "sessions",
        AlertRules.DatabaseDeadlocks => "deadlocks",
        AlertRules.DatabaseAgentJob or AlertRules.JobFailed => "failed",
        AlertRules.AgentLoss => "times",
        AlertRules.AgentOutdated => "releases",
        AlertRules.NotReporting => "minutes",
        AlertRules.UptimeDown => "seconds",
        AlertRules.CertificateExpiry => "days",
        AlertRules.NPlusOne => "calls",
        AlertRules.NewIssue => string.Empty,
        _ when LogRuleIds.IsLogRule(rule) => "lines",
        _ when RuleCatalog.Find(rule) is { } catalog => catalog.Unit switch
        {
            MeasureUnit.Count => (catalog.Noun ?? "item") + "s",
            var unit => unit.ToString().ToLowerInvariant(),
        },
        _ => "ratio",
    };

    // A log rule's name, or words for one Veyra has not read since it started.
    private static string LogRuleName(string rule) => LogRuleTitles.Find(rule)?.Name ?? "A log rule";

    // "12 lines in 5 minutes, more than 5": what a log rule counted against what it alerts on.
    private static string LogLines(string rule, double value, TimeSpan window, double threshold)
    {
        var than = LogRuleTitles.LowerIsWorse(rule) ? "fewer than" : "more than";

        var limit = threshold.ToString("0", CultureInfo.InvariantCulture);

        return $"{Count(value, "line")} in {Minutes(window)}, {than} {limit}";
    }

    // "1 minute", "5 minutes".
    private static string Minutes(TimeSpan window)
    {
        var minutes = (long)Math.Round(window.TotalMinutes, MidpointRounding.AwayFromZero);

        return minutes == 1 ? "1 minute" : $"{minutes} minutes";
    }

    // "1 session", "3 sessions".
    private static string Count(double value, string noun)
    {
        var whole = (long)Math.Round(value, MidpointRounding.AwayFromZero);

        return whole == 1 ? $"1 {noun}" : $"{whole} {noun}s";
    }

    private static string Disk(AlertSubject subject) => $"disk {subject.Part ?? "?"} on {subject.Name}";

    // "Container shop-api on web-01"; the host is the subject's part (ADR 0018).
    private static string Container(AlertSubject subject) =>
        subject.Part is { } host ? $"Container {subject.Name} on {host}" : $"Container {subject.Name}";

    // "9 days", "1 day", "less than a day".
    private static string Days(double days)
    {
        if (days < 0.5)
        {
            return "less than a day";
        }

        var whole = (int)Math.Round(days, MidpointRounding.AwayFromZero);

        return whole == 1 ? "1 day" : $"{whole} days";
    }

    // "420 ms" below a second, "3.4 s" from one.
    private static string Seconds(double seconds) =>
        seconds < 1
            ? (seconds * 1000).ToString("0", CultureInfo.InvariantCulture) + " ms"
            : seconds.ToString("0.#", CultureInfo.InvariantCulture) + " s";

    // The level as receivers read it (ADR 0061). Advice is never sent, but a test may still word it.
    private static string SeverityName(AlertSeverity severity) => severity switch
    {
        AlertSeverity.Critical => "critical",
        AlertSeverity.Warning => "warning",
        _ => throw new ArgumentOutOfRangeException(nameof(severity), severity, "Not an alert level."),
    };

    private static string Capitalise(string word) => char.ToUpperInvariant(word[0]) + word[1..];

    // Readable lengths: "36 min", "1 h 36 min", "2 d 3 h".
    private static string Duration(TimeSpan span)
    {
        if (span.TotalDays >= 1)
        {
            return span.Hours == 0 ? $"{(int)span.TotalDays} d" : $"{(int)span.TotalDays} d {span.Hours} h";
        }

        if (span.TotalHours >= 1)
        {
            return span.Minutes == 0 ? $"{(int)span.TotalHours} h" : $"{(int)span.TotalHours} h {span.Minutes} min";
        }

        return $"{Math.Max(1, (int)Math.Round(span.TotalMinutes))} min";
    }

    private static string Time(DateTimeOffset at) =>
        at.ToUniversalTime().ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture);

    private static void Line(StringBuilder body, string label, string value) =>
        body.Append(label.PadRight(14)).Append(value).Append('\n');
}
