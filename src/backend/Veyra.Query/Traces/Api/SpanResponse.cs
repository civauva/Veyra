using Veyra.Core.Traces;

namespace Veyra.Query.Traces.Api;

/// <summary>One span of a trace.</summary>
/// <param name="SpanId">The span ID, 16 lower-case hex characters.</param>
/// <param name="ParentSpanId">The parent's span ID, or <see langword="null"/> for the root.</param>
/// <param name="Name">What the operation is.</param>
/// <param name="Kind">What the span does in its trace.</param>
/// <param name="Start">When it started.</param>
/// <param name="DurationMs">How long it took, in milliseconds to the microsecond.</param>
/// <param name="Status">How it ended.</param>
/// <param name="StatusMessage">Why it failed, when the sender said.</param>
/// <param name="Service">The service that sent it.</param>
/// <param name="Environment">Its environment, if any.</param>
/// <param name="Host">The host it ran on, if the sender said.</param>
/// <param name="Attributes">Its attributes.</param>
/// <param name="ResourceAttributes">The attributes of the resource that sent it.</param>
/// <param name="Events">Moments during the span, oldest first.</param>
/// <param name="Links">Pointers to other spans.</param>
/// <param name="Dropped">How much the sender or Veyra's limits left out.</param>
/// <param name="Depth">
/// How many ancestors it has among the spans sent; 0 for the root and for a span whose parent has not arrived (VEY-68).
/// </param>
/// <param name="Children">How many of its direct children were sent (VEY-68).</param>
/// <param name="MissingParent">Whether it names a parent that has not arrived (ADR 0014, VEY-68).</param>
/// <param name="AttributesHidden">
/// Whether the person's teams hide request details (ADR 0047), so its attributes, its resource's, and those of its
/// events and links hold only the keys that name what sent it, and the app says the rest is hidden.
/// </param>
/// <param name="Fold">
/// Set when the row stands for ten or more runs like it under one parent (VEY-166); <see langword="null"/> otherwise.
/// </param>
/// <param name="Layer">
/// The layer it is drawn in (ADR 0086): <c>browser</c>, <c>network</c>, <c>backend</c>, <c>database</c>, or <c>other</c>.
/// </param>
public sealed record SpanResponse(
    string SpanId,
    string? ParentSpanId,
    string Name,
    SpanKind Kind,
    DateTimeOffset Start,
    double DurationMs,
    SpanStatus Status,
    string? StatusMessage,
    string Service,
    string? Environment,
    string? Host,
    IReadOnlyDictionary<string, string> Attributes,
    IReadOnlyDictionary<string, string> ResourceAttributes,
    IReadOnlyList<SpanEvent> Events,
    IReadOnlyList<SpanLink> Links,
    SpanDropped Dropped,
    int Depth = 0,
    int Children = 0,
    bool MissingParent = false,
    bool AttributesHidden = false,
    FoldResponse? Fold = null,
    string? Layer = null);
