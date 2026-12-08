using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Sensitive;

/// <summary>
/// Masks traces for a person whose teams hide SQL text, log message bodies, or request details (ADR 0047): a span's
/// statement, status message, and attributes, the statements of its N+1s, and the calls of a service's routes.
/// </summary>
internal static class TraceMasks
{
    // The attributes a database span keeps its statement in: SQL text, whether or not request details are shown.
    private static readonly string[] _statementKeys = ["db.query.text", "db.statement"];

    /// <summary>A trace as the person may see it.</summary>
    /// <param name="trace">The trace as built from the stored spans.</param>
    /// <param name="spans">The stored spans, for what each N+1 ran.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The trace, masked.</returns>
    public static TraceResponse Hide(TraceResponse trace, IReadOnlyList<Span> spans, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(trace);
        ArgumentNullException.ThrowIfNull(spans);
        ArgumentNullException.ThrowIfNull(access);

        if (ShowsAll(access))
        {
            return trace;
        }

        var byId = spans
            .GroupBy(span => span.SpanId, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.First(), StringComparer.Ordinal);

        return trace with
        {
            Spans = [.. trace.Spans.Select(span => Hide(span, access))],
            Summary = trace.Summary with
            {
                // The diagnosis is read from the messages, which the person's teams hide.
                Diagnosis = access.ShowLogBodies ? trace.Summary.Diagnosis : null,
                Repeats =
                [
                    .. trace.Summary.Repeats.Select(repeat => repeat with
                    {
                        Statement = Statement(
                            repeat.Statement,
                            byId.GetValueOrDefault(repeat.FirstSpanId),
                            access),
                    }),
                ],
            },
        };
    }

    /// <summary>A span as the person may see it.</summary>
    /// <param name="span">The span, with its attributes as stored.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The span, masked.</returns>
    public static SpanResponse Hide(SpanResponse span, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(span);
        ArgumentNullException.ThrowIfNull(access);

        if (ShowsAll(access))
        {
            return span;
        }

        return span with
        {
            Name = SensitiveData.SpanName(span.Name, span.Attributes, access.ShowSqlText),
            StatusMessage = SensitiveData.Text(span.StatusMessage, access.ShowLogBodies),
            Attributes = Details(span.Attributes, access),
            ResourceAttributes = Details(span.ResourceAttributes, access),
            Events = [.. span.Events.Select(one => one with { Attributes = Details(one.Attributes, access) })],
            Links = [.. span.Links.Select(link => link with { Attributes = Details(link.Attributes, access) })],
            AttributesHidden = !access.ShowRequestDetails,
        };
    }

    /// <summary>
    /// The cause of a trace in the list as the person may see it: its message is a message body, and its span's name
    /// may be a statement.
    /// </summary>
    /// <param name="cause">The cause as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The cause, masked.</returns>
    public static TraceCauseResponse Hide(TraceFailure cause, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(cause);
        ArgumentNullException.ThrowIfNull(access);

        var name = access.ShowSqlText ? cause.SpanName : cause.PlainName ?? cause.SpanName;

        // A cause without a message names its span instead, which is no message body.
        var message = cause.Message == cause.SpanName
            ? name
            : SensitiveData.Text(cause.Message, access.ShowLogBodies);

        return new TraceCauseResponse(cause.Service, name, message);
    }

    /// <summary>
    /// A service's calls as the person may see them: a database statement read from a summary stays, any other is the
    /// marker when SQL text is hidden. Masked before the routes are put together, so each call keeps its own row.
    /// </summary>
    /// <param name="calls">The calls as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The calls, masked.</returns>
    public static RouteCalls Hide(RouteCalls calls, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(calls);
        ArgumentNullException.ThrowIfNull(access);

        if (access.ShowSqlText)
        {
            return calls;
        }

        return calls with
        {
            Calls =
            [
                .. calls.Calls.Select(call => call.Kind == RouteCallKind.Database && !call.Summarized
                    ? call with { Target = SensitiveData.Hidden }
                    : call),
            ],
        };
    }

    /// <summary>A stored span with its name masked, for the steps of an incident's path.</summary>
    /// <param name="span">The span.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The span, with a name that is not its statement when SQL text is hidden.</returns>
    public static Span Named(Span span, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(span);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? span
            : span with { Name = SensitiveData.SpanName(span.Name, span.Attributes, false) };
    }

    /// <summary>
    /// The attributes of a span, an event, or a link as the person may see them: only identity keys without request
    /// details, and the statement masked without SQL text even when request details are shown. Kept in key order, as
    /// the trace screen lists them.
    /// </summary>
    /// <param name="attributes">The attributes as stored.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The attributes, masked.</returns>
    public static IReadOnlyDictionary<string, string> Details(
        IReadOnlyDictionary<string, string> attributes,
        CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(attributes);
        ArgumentNullException.ThrowIfNull(access);

        if (access.ShowRequestDetails && (access.ShowSqlText || !_statementKeys.Any(attributes.ContainsKey)))
        {
            return attributes;
        }

        var masked = new SortedDictionary<string, string>(StringComparer.Ordinal);

        foreach (var (key, value) in SensitiveData.Details(attributes, access.ShowRequestDetails))
        {
            masked[key] = !access.ShowSqlText && _statementKeys.Contains(key) ? SensitiveData.Hidden : value;
        }

        return masked;
    }

    private static bool ShowsAll(CallerAccess access) =>
        access.ShowSqlText && access.ShowLogBodies && access.ShowRequestDetails;

    // What an N+1 ran: its summary when the span has one, which is no statement text; otherwise the marker.
    private static string Statement(string statement, Span? span, CallerAccess access)
    {
        if (access.ShowSqlText)
        {
            return statement;
        }

        return span?.Attributes.GetValueOrDefault("db.query.summary") is { Length: > 0 } summary
            ? summary
            : SensitiveData.Hidden;
    }
}
