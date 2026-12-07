using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Query.Logs;

namespace Veyra.Query.Explore;

/// <summary>
/// Which terms of Explore's one query each signal can use (ADR 0058). The query is parsed once, in the language of
/// ADR 0024; logs use every term, traces the terms they share with logs, and metrics only a service, a host, and an
/// environment. A term a signal cannot use is reported for that signal with its reason, never ignored, so a count or a
/// list never quietly means less than the query says.
/// </summary>
/// <remarks>
/// What the person's teams hide is refused here too (ADR 0047), with the reason the reads give, so the tab says why
/// before anything is read.
/// </remarks>
internal static class ExploreTerms
{
    /// <summary>Finds the terms a signal cannot use, at most one reason for each.</summary>
    /// <param name="terms">The parsed terms, in the order written.</param>
    /// <param name="signal">The signal that would read them.</param>
    /// <param name="access">The person's access, for what their teams hide.</param>
    /// <returns>The refusals, in the order of the terms; empty when the signal can use the whole query.</returns>
    public static IReadOnlyList<ExploreRefusal> Refusals(
        IReadOnlyList<LogQueryTerm> terms,
        ExploreSignal signal,
        CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(terms);
        ArgumentNullException.ThrowIfNull(access);

        var refusals = new List<ExploreRefusal>();
        var seen = new HashSet<LogQueryField>();

        foreach (var term in terms)
        {
            var reason = signal switch
            {
                ExploreSignal.Logs => ForLogs(term, access),
                ExploreSignal.Traces when !term.IsPlain => NotPlain("Traces"),
                ExploreSignal.Traces => ForTraces(term, access),
                _ when !term.IsPlain => NotPlain("Metrics"),
                _ => ForMetrics(term, seen),
            };

            if (reason is not null)
            {
                refusals.Add(new ExploreRefusal(term.Start, term.End, reason));
            }
        }

        return refusals;
    }

    // Traces and metrics read terms ANDed with : and >= only; the rest of the language is for log lines (ADR 0060).
    private static string NotPlain(string signal) =>
        $"{signal} take terms joined by AND. OR, NOT, comparisons, lists, has:, and wildcards are for log lines.";

    // Logs read every term; only what the person's teams hide is refused, as the logs endpoints refuse it.
    private static string? ForLogs(LogQueryTerm term, CallerAccess access) => term.Field switch
    {
        LogQueryField.Text when !access.ShowLogBodies => SensitiveData.BodiesProblem,
        LogQueryField.Stack when !access.ShowRequestDetails => SensitiveData.DetailsProblem,
        LogQueryField.Attribute => Hidden(term, access),
        _ => null,
    };

    // A trace is listed by its request, the root span: it has a name, a service, a host, and attributes, but no level,
    // and its spans and stack traces are read on its own page.
    private static string? ForTraces(LogQueryTerm term, CallerAccess access) => term.Field switch
    {
        LogQueryField.Level => "Traces have no level; level: is for log lines. A failed request shows as Failed.",
        LogQueryField.Span => "Traces are listed by request, not by span; span: is for log lines.",
        LogQueryField.Type => "Event types are the templates of log lines; type: is for logs.",
        LogQueryField.Stack => "Stack traces are in log lines; stack: is for logs.",
        LogQueryField.Trace when !IsTraceId(term.Value) => "A trace ID is 32 hexadecimal characters.",
        LogQueryField.Attribute => Hidden(term, access),
        _ => null,
    };

    // The trace list finds a trace by its whole ID, as the list's own search does.
    private static bool IsTraceId(string value) => value.Length == 32 && value.All(char.IsAsciiHexDigit);

    // A metric series keeps to one service, host, or environment; it has no text, level, request, or attribute filter.
    private static string? ForMetrics(LogQueryTerm term, HashSet<LogQueryField> seen) => term.Field switch
    {
        LogQueryField.Text => "Metrics have no text; words search log lines and request names.",
        LogQueryField.Level => "Metrics have no level; level: is for log lines.",
        LogQueryField.Trace => "Metrics are not kept per request; trace: is for logs and traces.",
        LogQueryField.Span => "Metrics are not kept per request; span: is for log lines.",
        LogQueryField.Type => "Event types are the templates of log lines; type: is for logs.",
        LogQueryField.Stack => "Stack traces are in log lines; stack: is for logs.",
        LogQueryField.Attribute =>
            $"{term.Key} is not a metric label, so metrics cannot keep to it. Metrics keep to service:, host:, and env:.",
        LogQueryField.Service when !seen.Add(term.Field) => "Metrics keep to one service at a time.",
        LogQueryField.Host when !seen.Add(term.Field) => "Metrics keep to one host at a time.",
        LogQueryField.Environment when !seen.Add(term.Field) => "Metrics keep to one environment at a time.",
        _ => null,
    };

    // An attribute that is a request detail, or a statement's text, is refused when the person's teams hide it.
    private static string? Hidden(LogQueryTerm term, CallerAccess access) =>
        SensitiveData.FilterProblem([term.Key!], access.ShowSqlText, access.ShowRequestDetails);
}
