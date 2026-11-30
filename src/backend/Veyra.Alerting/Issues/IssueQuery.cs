using Veyra.Core.Security;

namespace Veyra.Alerting.Issues;

/// <summary>Which issues to list (VEY-98): those seen in a window, filtered on the server.</summary>
/// <param name="From">The start of the window.</param>
/// <param name="To">Its end.</param>
/// <param name="Environments">Only these environments, or <see langword="null"/> for all of them.</param>
/// <param name="Service">One service, or <see langword="null"/> for all of them.</param>
/// <param name="State">One state, or <see langword="null"/> for every state.</param>
/// <param name="Limit">The most issues to list, those with the most errors in the window first.</param>
/// <param name="Blocks">Only issues of these services (ADR 0047); <see langword="null"/> for every one.</param>
public sealed record IssueQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<string>? Environments,
    string? Service,
    IssueState? State,
    int Limit = 100,
    VisibleBlocks? Blocks = null);
