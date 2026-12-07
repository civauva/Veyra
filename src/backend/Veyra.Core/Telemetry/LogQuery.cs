using Veyra.Core.LogQueries;
using Veyra.Core.Security;

namespace Veyra.Core.Telemetry;

/// <summary>
/// What to look for in the stored logs. Every filter except the time window is optional.
/// </summary>
/// <param name="From">The start of the time window, inclusive.</param>
/// <param name="To">The end of the time window, exclusive.</param>
/// <param name="MinimumSeverity">Only records at this severity or worse.</param>
/// <param name="Services">Only records from these services.</param>
/// <param name="Text">Words that must all appear in the message, ignoring case.</param>
/// <param name="TraceId">Only records of this trace, in lower-case hex.</param>
/// <param name="Limit">The most records to return.</param>
/// <param name="After">Where the previous page ended, or <see langword="null"/> for the first page.</param>
/// <param name="Environments">Only records from these environments; an empty list matches none.</param>
/// <param name="Attributes">Only records that have every one of these attributes with exactly this value.</param>
/// <param name="SpanId">Only records of this span, in lower-case hex, as a trace's chosen span asks (VEY-67).</param>
/// <param name="OldestFirst">
/// The oldest record first, as a trace lists its records (VEY-68); the newest first otherwise. Not with words.
/// </param>
/// <param name="Hosts">Only records from these hosts, by their <c>host.name</c> (ADR 0024).</param>
/// <param name="Levels">
/// Only records at exactly one of these severities (ADR 0024), beside <paramref name="MinimumSeverity"/>. An empty list
/// matches no record: it is how filters that exclude each other, such as two different traces, are told to storage.
/// </param>
/// <param name="Phrases">
/// Phrases the message must hold as written, ignoring case (ADR 0024). Their words are in <paramref name="Text"/> too,
/// so the word index finds the candidates and only those are checked for the phrase.
/// </param>
/// <param name="Stack">
/// Phrases the record's stack trace, its <c>exception.stacktrace</c>, must hold, ignoring case (ADR 0034).
/// </param>
/// <param name="ExcludedServices">
/// Records from these services are left out, as the Simple view of Logs leaves out the Veyra agent's own lines
/// (ADR 0032).
/// </param>
/// <param name="Blocks">
/// Only records of these blocks, by their own block or the host they came from: the blocks a person sees (ADR 0047).
/// Every block when <see langword="null"/>.
/// </param>
/// <param name="Condition">
/// What the query's <c>q</c> asks beyond plain filters, ANDed with them: <c>OR</c>, <c>NOT</c>, comparisons, wildcards,
/// lists, and <c>has:</c> (ADR 0060). Storage compiles it to SQL, and Live to a test in memory.
/// </param>
/// <param name="IndexedProperties">
/// The properties indexed on every day of the window (ADR 0060, section 4), so their terms in
/// <paramref name="Condition"/> are written to use their indexes. Storage fills it in when it is left out.
/// </param>
/// <param name="KeptBefore">
/// The start of the normal retention (ADR 0060 section 7): a window that starts before it also reads the lines a keep
/// rule kept longer. Storage fills it in.
/// </param>
public sealed record LogQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    LogSeverity? MinimumSeverity,
    IReadOnlyList<string>? Services,
    string? Text,
    string? TraceId,
    int Limit,
    LogCursor? After,
    IReadOnlyList<string>? Environments = null,
    IReadOnlyDictionary<string, string>? Attributes = null,
    string? SpanId = null,
    bool OldestFirst = false,
    IReadOnlyList<string>? Hosts = null,
    IReadOnlyList<LogSeverity>? Levels = null,
    IReadOnlyList<string>? Phrases = null,
    IReadOnlyList<string>? ExcludedServices = null,
    IReadOnlyList<string>? Stack = null,
    VisibleBlocks? Blocks = null,
    LogQueryNode? Condition = null,
    IReadOnlyDictionary<string, LogPropertyKind>? IndexedProperties = null,
    DateTimeOffset? KeptBefore = null);
