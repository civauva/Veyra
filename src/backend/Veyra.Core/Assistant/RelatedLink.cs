namespace Veyra.Core.Assistant;

/// <summary>A page that belongs with a thing, with one line saying why (ADR 0070).</summary>
/// <param name="Label">What the link opens, such as "checkout-api".</param>
/// <param name="Href">The app's path, such as <c>/services/checkout-api</c>.</param>
/// <param name="Why">Why it belongs, such as "Calls it, 12 a second".</param>
/// <param name="Rank">How relevant it is; the highest come first, and only the first eight are sent.</param>
/// <param name="Count">A number to show beside it, such as open alerts; <see langword="null"/> for none.</param>
/// <param name="Needs">
/// <c>Editor</c> or <c>Admin</c> when only that role is sent the link, so the panel can tag it; otherwise
/// <see langword="null"/>.
/// </param>
public sealed record RelatedLink(
    string Label,
    string Href,
    string Why,
    int Rank,
    int? Count = null,
    string? Needs = null);
