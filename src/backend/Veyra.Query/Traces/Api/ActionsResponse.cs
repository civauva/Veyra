namespace Veyra.Query.Traces.Api;

/// <summary>
/// A browser app's actions in a window, each with where its time went at p50 and p95 (ADR 0086), from its newest click
/// traces.
/// </summary>
/// <param name="Actions">The actions, the most clicked first.</param>
/// <param name="Traces">How many click traces were read.</param>
/// <param name="MaxTraces">The most read; when <paramref name="Traces"/> reaches it, older clicks were not read.</param>
/// <param name="Sampled">
/// Whether the splits count only clicks kept by the sample rate; when false, the app sent only failed, slow, or caught
/// clicks, and the splits are of those.
/// </param>
/// <param name="EnoughFor">How many of the actions had enough clicks for a split.</param>
public sealed record ActionsResponse(
    IReadOnlyList<ActionResponse> Actions,
    int Traces,
    int MaxTraces,
    bool Sampled,
    int EnoughFor);
