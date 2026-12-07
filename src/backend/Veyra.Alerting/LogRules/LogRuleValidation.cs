using System.Globalization;
using Veyra.Alerting.Api;
using Veyra.Core.Alerts;
using Veyra.Core.LogQueries;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// Checks an alert rule on a log query as an Editor saves it (ADR 0060 section 5), naming each problem by its field so
/// the editor shows it there.
/// </summary>
internal static class LogRuleValidation
{
    /// <summary>The longest name.</summary>
    public const int MaxName = 120;

    /// <summary>The most channels one rule sends to.</summary>
    public const int MaxChannels = 20;

    /// <summary>The highest count a rule compares with.</summary>
    public const long MaxThreshold = 1_000_000_000;

    private const int _maxSubject = 512;

    private const int _maxEnvironment = 200;

    private const int _maxMeaning = 2_000;

    private const int _maxFix = 4_000;

    /// <summary>
    /// Checks every field.
    /// </summary>
    /// <param name="input">The rule as the editor sent it.</param>
    /// <param name="draft">The rule, when every field is right; otherwise null.</param>
    /// <returns>Each wrong field's problems, by its name in the request; empty when the rule is right.</returns>
    public static IReadOnlyDictionary<string, string[]> Validate(LogRuleInput input, out LogRuleDraft? draft)
    {
        ArgumentNullException.ThrowIfNull(input);

        var errors = new Dictionary<string, string[]>(StringComparer.Ordinal);
        void Fail(string field, string message) => errors[field] = [message];

        var name = input.Name?.Trim() ?? string.Empty;

        if (name.Length is 0 or > MaxName)
        {
            Fail("name", $"Name the rule in 1 to {MaxName} characters.");
        }

        var query = input.Query?.Trim() ?? string.Empty;

        if (query.Length == 0)
        {
            Fail("query", "Write the query whose lines count, as in Explore.");
        }
        else if (LogQueryParser.Parse(query).Error is { } error)
        {
            Fail(
                "query",
                string.Create(CultureInfo.InvariantCulture, $"At character {error.Position + 1}: {error.Message}"));
        }

        var environment = string.IsNullOrWhiteSpace(input.Environment) ? null : input.Environment.Trim();

        if (environment?.Length > _maxEnvironment)
        {
            Fail("environment", $"An environment's name has at most {_maxEnvironment} characters.");
        }

        var kind = input.SubjectKind switch
        {
            "service" => AlertBlockKind.Service,
            "host" => AlertBlockKind.Host,
            _ => (AlertBlockKind?)null,
        };

        if (kind is null)
        {
            Fail("subjectKind", "Put the alert on a service or a host.");
        }

        var subjectName = input.SubjectName?.Trim() ?? string.Empty;

        if (subjectName.Length is 0 or > _maxSubject)
        {
            Fail("subjectName", "Name the service or host the alert is on.");
        }

        if (input.WindowMinutes is not (>= 1 and <= 60))
        {
            Fail("windowMinutes", "Count over 1 to 60 minutes.");
        }

        var comparison = input.Comparison switch
        {
            "above" => LogRuleComparison.Above,
            "below" => LogRuleComparison.Below,
            _ => (LogRuleComparison?)null,
        };

        if (comparison is null)
        {
            Fail("comparison", "Alert on more lines than the count, or on fewer.");
        }

        var lowest = comparison == LogRuleComparison.Below ? 1 : 0;

        if (input.Threshold is not { } threshold || threshold < lowest || threshold > MaxThreshold)
        {
            Fail(
                "threshold",
                lowest == 1
                    ? "Fewer than 1 line can never happen: give a count of at least 1."
                    : "Give a count of 0 or more.");
        }

        var severity = input.Severity switch
        {
            "critical" => AlertSeverity.Critical,
            "warning" => AlertSeverity.Warning,
            "advice" => AlertSeverity.Advice,
            _ => (AlertSeverity?)null,
        };

        if (severity is null)
        {
            Fail("severity", "Choose critical, warning, or advice.");
        }

        var meaning = input.Meaning?.Trim() ?? string.Empty;

        if (meaning.Length is 0 or > _maxMeaning)
        {
            Fail("meaning", "Say what the alert means, so whoever receives it knows what is wrong.");
        }

        var fix = input.Fix?.Trim() ?? string.Empty;

        if (fix.Length is 0 or > _maxFix)
        {
            Fail("fix", "Say how to fix it, so whoever receives it knows what to do.");
        }

        var channels = input.Channels?.Distinct().ToList() ?? [];

        if (channels.Count > MaxChannels)
        {
            Fail("channels", $"Send to at most {MaxChannels} channels.");
        }

        draft = errors.Count > 0
            ? null
            : new LogRuleDraft(
                name,
                query,
                environment,
                new AlertSubject(kind!.Value, subjectName),
                TimeSpan.FromMinutes(input.WindowMinutes!.Value),
                comparison!.Value,
                input.Threshold!.Value,
                severity!.Value,
                meaning,
                fix,
                input.Enabled ?? true,
                channels);

        return errors;
    }
}
