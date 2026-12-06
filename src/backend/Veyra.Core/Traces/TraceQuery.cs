using Veyra.Core.Security;

namespace Veyra.Core.Traces;

/// <summary>Which traces to list: a time window and filters on each trace's root span.</summary>
/// <param name="From">The start of the window, inclusive, on the root span's start.</param>
/// <param name="To">The end of the window, exclusive.</param>
/// <param name="Services">Only traces whose root span came from one of these services.</param>
/// <param name="Environments">
/// Only traces whose root span came from one of these environments; an empty list matches none.
/// </param>
/// <param name="FailedOnly">Only traces whose request failed: the root span has error status.</param>
/// <param name="MinDuration">Only traces that took at least this long.</param>
/// <param name="MaxDuration">Only traces that took at most this long.</param>
/// <param name="Name">Only traces whose root span's name contains this, ignoring case.</param>
/// <param name="Attributes">Only traces whose root span has all these attributes.</param>
/// <param name="Limit">The most traces on a page.</param>
/// <param name="After">
/// The page of the list to continue, made in <see cref="Order"/>, or <see langword="null"/> for its first.
/// </param>
/// <param name="Sort">
/// The order of the list (VEY-165); newest first when <see langword="null"/>. The chart and the services always read
/// the newest traces.
/// </param>
/// <param name="Blocks">
/// Only traces whose root span came from one of these blocks, by its service or its host: the blocks a person sees
/// (ADR 0047). Every block when <see langword="null"/>.
/// </param>
/// <param name="NotFailed">Only traces whose request did not fail: the list's OK traces with a duration bound.</param>
/// <param name="MinSpans">
/// Only traces with at least this many spans (VEY-165); read among the newest traces, see <see cref="ReadsNewest"/>.
/// </param>
/// <param name="MaxSpans">Only traces with at most this many spans; read like <paramref name="MinSpans"/>.</param>
/// <param name="Hosts">Only traces whose root span came from one of these hosts, by <c>host.name</c> (ADR 0058).</param>
/// <param name="TraceId">Only this trace, by its ID in lower case (ADR 0058).</param>
/// <param name="Words">
/// Only traces whose root span's name contains every one of these, ignoring case: the words and phrases of Explore's
/// query (ADR 0058).
/// </param>
/// <param name="SpanAttributes">
/// Only traces that have, for each of these attributes, a span that carries it: the root or any span under it, such as
/// the statement or the host a request called (ADR 0058). Each one may be on another span, of the environments and
/// blocks the person sees; read among the newest traces, see <see cref="ReadsNewest"/>.
/// </param>
public sealed record TraceQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<string>? Services = null,
    IReadOnlyList<string>? Environments = null,
    bool FailedOnly = false,
    TimeSpan? MinDuration = null,
    TimeSpan? MaxDuration = null,
    string? Name = null,
    IReadOnlyDictionary<string, string>? Attributes = null,
    int Limit = 50,
    TraceListCursor? After = null,
    TraceSort? Sort = null,
    VisibleBlocks? Blocks = null,
    bool NotFailed = false,
    int? MinSpans = null,
    int? MaxSpans = null,
    IReadOnlyList<string>? Hosts = null,
    string? TraceId = null,
    IReadOnlyList<string>? Words = null,
    IReadOnlyList<KeyValuePair<string, string>>? SpanAttributes = null)
{
    /// <summary>The most traces a read limited to the newest traces of the window reads (VEY-165).</summary>
    public const int NewestRead = 20_000;

    /// <summary>The order of the list: <see cref="Sort"/>, or newest first.</summary>
    public TraceSort Order => Sort ?? TraceSort.Newest;

    /// <summary>
    /// Whether the list and the figures are read among the <see cref="NewestRead"/> newest traces of the window: the
    /// span count is kept per trace, not on its root span, so no index orders or filters a whole window by it; and a
    /// value any span may carry is looked for trace by trace, which a value millions of spans carry keeps bounded.
    /// </summary>
    public bool ReadsNewest =>
        Order.ReadsNewest || MinSpans is not null || MaxSpans is not null || SpanAttributes is { Count: > 0 };
}
