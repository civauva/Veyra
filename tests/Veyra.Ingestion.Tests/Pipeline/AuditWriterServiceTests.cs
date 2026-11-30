using Microsoft.Extensions.Logging.Abstractions;
using Veyra.Core.Audit;
using Veyra.Ingestion.Pipeline;
using Veyra.Testing;

namespace Veyra.Ingestion.Tests.Pipeline;

/// <summary>The writer that chains queued audit records into the audit trail (ADR 0041).</summary>
public class AuditWriterServiceTests
{
    [Fact]
    public async Task ExecuteAsync_QueuedRecords_AreChainedAndTheQueueEmpties()
    {
        var queue = Queue();
        var writer = new RecordingWriter();
        using var service = new AuditWriterService(
            queue,
            writer,
            TimeProvider.System,
            NullLogger<AuditWriterService>.Instance);

        await service.StartAsync(default);
        queue.TryEnqueue([Record("ana.k"), Record("ivan.r")]);
        await WaitUntilAsync(() => writer.Written.Count == 2);
        await service.StopAsync(default);

        Assert.Equal(["ana.k", "ivan.r"], writer.Written.Select(record => record.Actor));
        Assert.Equal(0, queue.QueuedRecords);
    }

    [Fact]
    public async Task StopAsync_DatabaseAwayAtFirst_WritesWhatIsLeftBeforeItEnds()
    {
        var queue = Queue();
        var writer = new RecordingWriter { FailuresLeft = 1 };
        using var service = new AuditWriterService(
            queue,
            writer,
            TimeProvider.System,
            NullLogger<AuditWriterService>.Instance);

        await service.StartAsync(default);
        queue.TryEnqueue([Record("ana.k")]);
        await WaitUntilAsync(() => writer.Attempts >= 1);
        await service.StopAsync(default);

        Assert.Equal("ana.k", Assert.Single(writer.Written).Actor);
    }

    private static AuditQueue Queue() =>
        new(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxQueueLength = 100 }));

    private static AuditRecord Record(string actor) => new(
        DateTimeOffset.UtcNow,
        "vpower",
        "production",
        "audit.signin",
        actor,
        null,
        "success",
        "Signed in",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>());

    private static async Task WaitUntilAsync(Func<bool> condition)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(5);

        while (!condition() && DateTime.UtcNow < deadline)
        {
            await Task.Delay(20);
        }

        Assert.True(condition(), "The condition was not met in time.");
    }

    private sealed class RecordingWriter : IAuditWriter
    {
        private int _attempts;

        public int FailuresLeft { get; set; }

        public int Attempts => Volatile.Read(ref _attempts);

        public List<AuditRecord> Written { get; } = [];

        public Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref _attempts);

            if (FailuresLeft > 0)
            {
                FailuresLeft--;

                throw new InvalidOperationException("The database is away.");
            }

            lock (Written)
            {
                Written.AddRange(records);
            }

            return Task.CompletedTask;
        }
    }
}
