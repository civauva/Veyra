using Veyra.Core.Advice;
using Veyra.Core.Security;

namespace Veyra.Alerting.Advice;

/// <summary>
/// The sources of the Advice list (ADR 0067), as its rows and its <c>source</c> filter spell them, and the area of
/// access (ADR 0047) each needs.
/// </summary>
internal static class AdviceSources
{
    /// <summary>An open alert at the Advice level (ADR 0061).</summary>
    public const string Alert = "Alert";

    /// <summary>An N+1 finding that is not gone (ADR 0039).</summary>
    public const string NPlusOne = "NPlusOne";

    /// <summary>Every source, in the order the list names them.</summary>
    public static readonly IReadOnlyList<string> All =
        [Alert, NPlusOne, FindingSources.SqlServer, FindingSources.Tuning];

    /// <summary>Reads a source as a request spells it, in any case.</summary>
    /// <param name="word">The word.</param>
    /// <param name="source">The source, spelled as here, when the word is one.</param>
    /// <returns>Whether it is.</returns>
    public static bool TryParse(string? word, out string source)
    {
        source = All.FirstOrDefault(one => string.Equals(one, word?.Trim(), StringComparison.OrdinalIgnoreCase)) ?? "";

        return source.Length > 0;
    }

    /// <summary>
    /// The area a person must view to see a source's rows: Alerts for alerts, Traces for N+1 findings, and Databases
    /// for a SQL Server's findings and tuning advice.
    /// </summary>
    /// <param name="source">One of <see cref="All"/>.</param>
    /// <returns>The area.</returns>
    public static AccessArea AreaOf(string source) => source switch
    {
        Alert => AccessArea.Alerts,
        NPlusOne => AccessArea.Traces,
        _ => AccessArea.Databases,
    };

    /// <summary>The sources a person may see, of those asked for.</summary>
    /// <param name="asked">The sources asked for; every one when empty.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The sources, in the order of <see cref="All"/>.</returns>
    public static IReadOnlyList<string> Readable(IReadOnlyCollection<string> asked, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(asked);
        ArgumentNullException.ThrowIfNull(access);

        return
        [
            .. All.Where(source => (asked.Count == 0 || asked.Contains(source))
                && access.May(AreaOf(source), AreaLevel.View)),
        ];
    }
}
