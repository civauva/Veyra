namespace Veyra.Query.Flow;

/// <summary>What reads the stored telemetry (ADR 0045).</summary>
/// <param name="LiveStreams">Live streams open now.</param>
/// <param name="OpenAlerts">Open alerts.</param>
/// <param name="OpenWarnings">Open alerts that are warnings.</param>
/// <param name="EvaluationSeconds">How often the alert rules are evaluated.</param>
/// <param name="PendingNotifications">Notifications not tried yet.</param>
/// <param name="RetryingNotifications">Notifications that failed and will be tried again.</param>
public sealed record DataFlowConsumersResponse(
    int LiveStreams,
    int OpenAlerts,
    int OpenWarnings,
    double EvaluationSeconds,
    long PendingNotifications,
    long RetryingNotifications);
