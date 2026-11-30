namespace Veyra.Query.Flow;

/// <summary>The Data flow screen's answer (VEY-125, ADR 0045): how telemetry moves through Veyra now.</summary>
/// <param name="At">When it was made.</param>
/// <param name="Since">When Veyra started counting: its start.</param>
/// <param name="Figures">The five figures across the top.</param>
/// <param name="Senders">Each kind of sender: sdk, collector, agent, browser.</param>
/// <param name="Receiver">The OTLP receiver.</param>
/// <param name="Queues">One queue per signal: logs, metrics, traces.</param>
/// <param name="Writers">The writers that drain the queues.</param>
/// <param name="Storage">PostgreSQL and its stores.</param>
/// <param name="Consumers">What reads the stored telemetry.</param>
/// <param name="Work">Veyra's own background work.</param>
public sealed record DataFlowResponse(
    DateTimeOffset At,
    DateTimeOffset Since,
    DataFlowFiguresResponse Figures,
    IReadOnlyList<DataFlowSenderResponse> Senders,
    DataFlowReceiverResponse Receiver,
    IReadOnlyList<DataFlowQueueResponse> Queues,
    DataFlowWritersResponse Writers,
    DataFlowStorageResponse Storage,
    DataFlowConsumersResponse Consumers,
    IReadOnlyList<DataFlowWorkResponse> Work);
