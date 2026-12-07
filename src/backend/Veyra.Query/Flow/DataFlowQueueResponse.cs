namespace Veyra.Query.Flow;

/// <summary>One ingestion queue (ADR 0045).</summary>
/// <param name="Signal">logs, metrics, or traces.</param>
/// <param name="Label">Such as "Logs queue".</param>
/// <param name="Queued">Records waiting now.</param>
/// <param name="Capacity">Its limit, from Settings → Ingestion.</param>
/// <param name="Ratio">How full it is, 0 to 1.</param>
/// <param name="InPerSecond">Records entering per second, over 10 seconds.</param>
/// <param name="OutPerSecond">Records stored per second, over 10 seconds.</param>
/// <param name="DroppedLastHour">Records refused in the last hour because it was full.</param>
/// <param name="RuleDroppedLastHour">
/// Records dropped in the last hour before they were queued, by drop rules and ingestion keys' minimum levels.
/// </param>
/// <param name="State">warning, caution, ok, or unknown.</param>
public sealed record DataFlowQueueResponse(
    string Signal,
    string Label,
    int Queued,
    int Capacity,
    double Ratio,
    double InPerSecond,
    double OutPerSecond,
    long DroppedLastHour,
    string State,
    long RuleDroppedLastHour = 0);
