using Microsoft.Extensions.Logging;
using Veyra.Core.Audit;

namespace Veyra.Mcp.Calls;

/// <summary>
/// Records every call an AI agent makes (ADR 0084): in the monitor's store, to those watching live, and in the audit
/// trail. A store that fails is logged, never hidden: the audit trail still has the call.
/// </summary>
/// <param name="store">The monitor's store.</param>
/// <param name="feed">Those watching live.</param>
/// <param name="audit">The audit trail.</param>
/// <param name="logger">Where failures are logged.</param>
internal sealed partial class AgentCallRecorder(
    AgentCallStore store,
    AgentCallFeed feed,
    IAuditWriter audit,
    ILogger<AgentCallRecorder> logger)
{
    /// <summary>Records one call.</summary>
    /// <param name="call">The call.</param>
    /// <param name="cancellationToken">Stops the writes.</param>
    /// <returns>A task that ends once it is recorded.</returns>
    public async Task RecordAsync(AgentCall call, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(call);

        feed.Publish(call with { Answer = null });

        await audit.WriteAsync(
            [
                new AuditRecord(
                    call.At,
                    VeyraAudit.Service,
                    null,
                    VeyraAudit.McpCall,
                    $"agent key {call.KeyName}",
                    $"tool {call.Tool}",
                    call.Outcome == "answered" ? "success" : "failure",
                    $"The agent {call.KeyName} called {call.Tool}: {call.Outcome}, {call.Rows} rows, {call.Bytes} bytes, "
                    + $"{call.Masked} masked.",
                    null,
                    null,
                    new Dictionary<string, string>
                    {
                        ["veyra.agent_key.id"] = call.KeyId.ToString(),
                        ["veyra.mcp.tool"] = call.Tool,
                        ["veyra.mcp.arguments"] = call.Arguments,
                        ["veyra.mcp.status"] = call.Status.ToString(System.Globalization.CultureInfo.InvariantCulture),
                        ["veyra.mcp.bytes"] = call.Bytes.ToString(System.Globalization.CultureInfo.InvariantCulture),
                        ["veyra.mcp.masked"] = call.Masked.ToString(System.Globalization.CultureInfo.InvariantCulture),
                    },
                    new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service }),
            ],
            cancellationToken);

        try
        {
            await store.InsertAsync(call, cancellationToken);
        }
        catch (Npgsql.NpgsqlException exception)
        {
            LogNotStored(exception, call.Id, call.Tool);
        }
    }

    [LoggerMessage(EventId = 9411, Level = LogLevel.Error, Message = "The AI agent call {CallId} to {Tool} was not stored")]
    private partial void LogNotStored(Exception exception, Guid callId, string tool);
}
