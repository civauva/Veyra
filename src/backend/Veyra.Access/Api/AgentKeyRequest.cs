namespace Veyra.Access.Api;

/// <summary>An agent key an Admin asks for (ADR 0084).</summary>
/// <param name="Name">What to call it.</param>
/// <param name="TeamId">The team whose access the agent gets.</param>
/// <param name="ShowSqlText">Whether the agent sees SQL statement text.</param>
/// <param name="ShowLogBodies">Whether the agent sees log message bodies.</param>
/// <param name="ShowRequestDetails">Whether the agent sees request details.</param>
/// <param name="ShowSourceCode">Whether the agent may read the code around a stack frame.</param>
/// <param name="ExpiresInDays">How many days it lasts, 1 to 90; 30 when left out.</param>
/// <param name="AllowedNetworks">Addresses or networks it may come from; any when left out or empty.</param>
public sealed record AgentKeyRequest(
    string? Name,
    Guid? TeamId,
    bool ShowSqlText,
    bool ShowLogBodies,
    bool ShowRequestDetails,
    bool ShowSourceCode,
    int? ExpiresInDays,
    IReadOnlyList<string>? AllowedNetworks);
