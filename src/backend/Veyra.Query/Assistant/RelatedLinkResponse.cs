namespace Veyra.Query.Assistant;

/// <summary>A page that belongs with a thing, with why (ADR 0070).</summary>
/// <param name="Label">What the link opens.</param>
/// <param name="Href">The app's path.</param>
/// <param name="Why">Why it belongs, in one line.</param>
/// <param name="Count">A number to show beside it; <see langword="null"/> for none.</param>
/// <param name="Needs"><c>Editor</c> or <c>Admin</c> when only that role is sent it; otherwise null.</param>
public sealed record RelatedLinkResponse(string Label, string Href, string Why, int? Count, string? Needs);
