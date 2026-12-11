namespace Veyra.Agents.Agents;

/// <summary>What an agent's Collector costs on its machine now (VEY-135, ADR 0077).</summary>
/// <param name="CpuCores">
/// The CPU it used over its last minute, in cores: 0.1 is a tenth of one core. <see langword="null"/> until it has sent
/// two measurements.
/// </param>
/// <param name="MemoryBytes">Its resident memory, in bytes; <see langword="null"/> until it has sent it.</param>
internal sealed record AgentUsageReading(double? CpuCores, long? MemoryBytes);
