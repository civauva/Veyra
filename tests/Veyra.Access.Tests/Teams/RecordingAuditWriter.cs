using Veyra.Core.Audit;

namespace Veyra.Access.Tests.Teams;

/// <summary>Keeps what would go into the audit trail, so tests can say what was recorded.</summary>
internal sealed class RecordingAuditWriter : IAuditWriter
{
    /// <summary>Every record written, in order.</summary>
    public List<AuditRecord> Records { get; } = [];

    /// <inheritdoc/>
    public Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken)
    {
        Records.AddRange(records);

        return Task.CompletedTask;
    }
}
