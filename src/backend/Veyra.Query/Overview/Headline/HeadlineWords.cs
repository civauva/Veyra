using Veyra.Core.Alerts;

using Veyra.Query.Overview.Headline.Api;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// The Overview's verdict in words (ADR 0081), written once on the server so every look says it alike. Pure.
/// </summary>
internal static class HeadlineWords
{
    private static readonly string[] _numbers =
        ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

    /// <summary>The verdict: whether anything needs the person, and the worst of it.</summary>
    /// <param name="total">How many things are watched.</param>
    /// <param name="silent">How many of them stopped reporting.</param>
    /// <param name="problems">The open problems, worst first.</param>
    /// <returns>The verdict.</returns>
    public static HeadlineVerdict Verdict(int total, int silent, IReadOnlyList<HeadlineProblem> problems)
    {
        ArgumentNullException.ThrowIfNull(problems);

        if (problems.Count == 0)
        {
            return (total, silent) switch
            {
                (0, _) => new HeadlineVerdict(
                    "ok",
                    "Nothing is watched here yet.",
                    "Send telemetry or add a check, and it shows here."),
                (_, > 0) => new HeadlineVerdict(
                    "warning",
                    $"{Capital(Things(silent))} stopped reporting.",
                    "Everything still reporting is healthy."),
                (1, _) => new HeadlineVerdict("ok", "The one thing watched is healthy.", null),
                _ => new HeadlineVerdict("ok", $"All {total} are healthy.", null),
            };
        }

        var critical = problems.Where(problem => problem.Level == AlertSeverity.Critical).ToList();
        var level = critical.Count > 0 ? "critical" : "warning";
        var sentence = problems.Count == 1
            ? "One thing needs you."
            : $"{Capital(Number(problems.Count))} things need you.";

        return new HeadlineVerdict(level, sentence, Detail(problems, critical));
    }

    private static string Detail(IReadOnlyList<HeadlineProblem> problems, List<HeadlineProblem> critical)
    {
        if (problems.Count == 1)
        {
            var only = problems[0];
            var what = only.Level == AlertSeverity.Critical ? "It is critical" : "It is a warning";

            return only.AcknowledgedBy is { } by ? $"{what}, and {by} is on it." : $"{what} and nobody is on it yet.";
        }

        // Who is on it is said of the critical ones when there are any: they are the ones that cannot wait.
        IReadOnlyList<HeadlineProblem> about = critical.Count > 0 ? critical : problems;
        var subject = critical.Count switch
        {
            0 => problems.Count == 2 ? "Both are warnings" : "All are warnings",
            _ when critical.Count == problems.Count => problems.Count == 2 ? "Both are critical" : "All are critical",
            1 => "One is critical",
            var some => $"{Capital(Number(some))} are critical",
        };
        var nobody = about.Count(problem => problem.AcknowledgedBy is null);

        return (nobody, about.Count) switch
        {
            (0, 1) => $"{subject}, and someone is on it.",
            (0, _) => $"{subject}, and someone is on each.",
            (1, 1) => $"{subject} and nobody is on it yet.",
            var (none, all) when none == all => $"{subject} and nobody is on them yet.",
            var (none, _) => $"{subject}; {Number(none)} {(none == 1 ? "has" : "have")} nobody on it yet.",
        };
    }

    private static string Things(int count) => count == 1 ? "one thing" : $"{Number(count)} things";

    private static string Number(int count) => count < _numbers.Length ? _numbers[count] : count.ToString(System.Globalization.CultureInfo.InvariantCulture);

    private static string Capital(string words) => char.ToUpperInvariant(words[0]) + words[1..];
}
