using System.Collections.Concurrent;
using Veyra.Core.Agents;
using Veyra.Core.Telemetry;

namespace Veyra.Agents.Agents;

/// <summary>
/// Keeps what each agent's Collector costs on its machine, in memory, by the key it sends with (ADR 0077). The agent
/// sends its CPU time and memory once a minute; a restart of Veyra shows them again within two minutes, so nothing is
/// stored.
/// </summary>
/// <param name="clock">The clock that says when figures are too old to show.</param>
internal sealed class AgentUsage(TimeProvider clock) : IAgentUsage
{
    /// <summary>
    /// How long figures are shown after the agent last sent them. Five of its one-minute rounds: an agent that stopped
    /// sending shows no figures rather than old ones.
    /// </summary>
    public static readonly TimeSpan Fresh = TimeSpan.FromMinutes(5);

    private readonly ConcurrentDictionary<Guid, Entry> _entries = new();

    /// <inheritdoc />
    public void Record(Guid keyId, string metric, DateTimeOffset? start, DateTimeOffset timestamp, double value)
    {
        var entry = _entries.GetOrAdd(keyId, _ => new Entry());

        lock (entry)
        {
            if (string.Equals(metric, AgentTelemetry.OwnCpuMetric, StringComparison.Ordinal))
            {
                entry.AddCpu(start, timestamp, value);
            }
            else if (string.Equals(metric, AgentTelemetry.OwnMemoryMetric, StringComparison.Ordinal))
            {
                entry.AddMemory(timestamp, value);
            }
        }
    }

    /// <summary>Reads what an agent costs now.</summary>
    /// <param name="keyId">The agent's ingestion key.</param>
    /// <returns>The figures, or <see langword="null"/> when it sent none in the last <see cref="Fresh"/>.</returns>
    public AgentUsageReading? Read(Guid keyId)
    {
        if (!_entries.TryGetValue(keyId, out var entry))
        {
            return null;
        }

        var since = clock.GetUtcNow() - Fresh;

        lock (entry)
        {
            var cpu = entry.CpuAt > since ? entry.CpuCores : null;
            var memory = entry.MemoryAt > since ? entry.MemoryBytes : null;

            return cpu is null && memory is null ? null : new AgentUsageReading(cpu, memory);
        }
    }

    private sealed class Entry
    {
        private DateTimeOffset? _lastCpuAt;

        private double _lastCpu;

        private DateTimeOffset? _lastStart;

        public double? CpuCores { get; private set; }

        public DateTimeOffset CpuAt { get; private set; }

        public long? MemoryBytes { get; private set; }

        public DateTimeOffset MemoryAt { get; private set; }

        // CPU time only grows while the Collector runs: the cores it used are the growth over the time between two
        // points. A point no later than the last is a repeat. A new start, or a fall, means the Collector started
        // again from zero: the supervisor restarts it on every new configuration, and growth across that is not use.
        public void AddCpu(DateTimeOffset? start, DateTimeOffset at, double seconds)
        {
            if (_lastCpuAt is { } last && at <= last)
            {
                return;
            }

            var sameRun = start is null || _lastStart is null || start == _lastStart;
            _lastStart = start ?? _lastStart;

            if (_lastCpuAt is { } previous && sameRun && seconds >= _lastCpu)
            {
                CpuCores = (seconds - _lastCpu) / (at - previous).TotalSeconds;
                CpuAt = at;
            }

            _lastCpuAt = at;
            _lastCpu = seconds;
        }

        public void AddMemory(DateTimeOffset at, double bytes)
        {
            if (at < MemoryAt)
            {
                return;
            }

            MemoryBytes = (long)bytes;
            MemoryAt = at;
        }
    }
}
