namespace Veyra.Query.Overview.Headline.Api;

/// <summary>How the environment stands, in words, at the top of the Overview (ADR 0081).</summary>
/// <param name="Level"><c>ok</c>, <c>warning</c>, or <c>critical</c>: the colour of the hero.</param>
/// <param name="Sentence">The verdict, such as <c>Two things need you.</c>.</param>
/// <param name="Detail">The worst of it in a second sentence; null when there is nothing to add.</param>
public sealed record HeadlineVerdict(string Level, string Sentence, string? Detail);
