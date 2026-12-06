namespace Veyra.Query.Explore.Api;

/// <summary>Whether one signal can read Explore's query, and if not, which terms stop it (ADR 0058).</summary>
/// <param name="Usable">Whether the signal can use every term, so its tab reads and counts.</param>
/// <param name="Refusals">The terms it cannot use, in the order written; empty when it is usable.</param>
public sealed record ExploreSignalResponse(bool Usable, IReadOnlyList<ExploreRefusalResponse> Refusals);
