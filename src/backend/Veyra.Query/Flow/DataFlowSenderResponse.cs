namespace Veyra.Query.Flow;

/// <summary>One kind of sender (ADR 0045).</summary>
/// <param name="Kind">sdk, collector, agent, or browser.</param>
/// <param name="Label">Its name for people, such as "OTel SDKs".</param>
/// <param name="Count">Distinct senders of this kind in the last 10 minutes.</param>
/// <param name="Names">Up to five of their names, most records first.</param>
/// <param name="Signals">The signals they sent: logs, metrics, traces.</param>
/// <param name="PerSecond">Records accepted per second, over 10 seconds.</param>
/// <param name="RefusedPerMinute">Requests refused in the last minute for a full queue.</param>
/// <param name="State">warning, caution, ok, or unknown.</param>
/// <param name="Href">Where to see them.</param>
public sealed record DataFlowSenderResponse(
    string Kind,
    string Label,
    int Count,
    IReadOnlyList<string> Names,
    IReadOnlyList<string> Signals,
    double PerSecond,
    long RefusedPerMinute,
    string State,
    string Href);
