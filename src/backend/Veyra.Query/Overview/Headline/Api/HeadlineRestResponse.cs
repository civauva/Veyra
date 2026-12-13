namespace Veyra.Query.Overview.Headline.Api;

/// <summary>The problems beyond the cards, said in one row (ADR 0081).</summary>
/// <param name="Count">How many more problems are open.</param>
/// <param name="Critical">How many of them are critical.</param>
/// <param name="Warning">How many are warnings.</param>
/// <param name="Things">The things of the first few, by name.</param>
public sealed record HeadlineRestResponse(int Count, int Critical, int Warning, IReadOnlyList<string> Things);
