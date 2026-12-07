using Veyra.Core.Things;

namespace Veyra.Alerting.Advice;

/// <summary>Which rows of the Advice list to read (ADR 0067), as the request asked for them.</summary>
/// <param name="Sources">The sources asked for; every one when empty.</param>
/// <param name="Kind">One of the <see cref="ThingKinds"/>, or <see langword="null"/> for every kind.</param>
/// <param name="Environment">One environment, or <see langword="null"/> for every one the person sees.</param>
/// <param name="Thing">One thing, or <see langword="null"/> for every thing.</param>
/// <param name="Sort">The order.</param>
/// <param name="After">Where the previous page ended, or <see langword="null"/> for the first page.</param>
/// <param name="Limit">The most rows on the page.</param>
internal sealed record AdviceQuery(
    IReadOnlyCollection<string> Sources,
    string? Kind,
    string? Environment,
    ThingId? Thing,
    AdviceSort Sort,
    AdviceCursor? After,
    int Limit);
