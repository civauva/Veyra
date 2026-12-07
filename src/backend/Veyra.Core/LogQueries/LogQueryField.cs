namespace Veyra.Core.LogQueries;

/// <summary>What a term of a log query filters on (ADR 0024, ADR 0060).</summary>
public enum LogQueryField
{
    /// <summary>A bare word or a quoted phrase, matched against the message.</summary>
    Text,

    /// <summary><c>service:</c>, the same as the <c>service</c> parameter.</summary>
    Service,

    /// <summary><c>env:</c> or <c>environment:</c>, the same as the <c>environment</c> parameter.</summary>
    Environment,

    /// <summary><c>host:</c>, the same as the <c>host</c> parameter.</summary>
    Host,

    /// <summary>
    /// <c>level:</c>, exactly that level, as the <c>level</c> parameter; or <c>level&gt;=</c>, that level or worse, as
    /// <c>severity</c>.
    /// </summary>
    Level,

    /// <summary><c>trace:</c>, the same as <c>traceId</c>.</summary>
    Trace,

    /// <summary><c>span:</c>, the same as <c>spanId</c>.</summary>
    Span,

    /// <summary>
    /// <c>stack:</c>, a phrase the record's stack trace holds, ignoring case (ADR 0034), such as
    /// <c>stack:"SettingsController.cs:line 161"</c>.
    /// </summary>
    Stack,

    /// <summary>
    /// Any other name: a record attribute. <c>key:value</c> is the same as <c>attribute=key:value</c>; the other
    /// operators compare, list, or test that the attribute is present (ADR 0060).
    /// </summary>
    Attribute,

    /// <summary>
    /// <c>type:</c>, an event type (ADR 0060, section 6): the lines written from one message template, its type as 16
    /// hexadecimal digits.
    /// </summary>
    Type,
}
