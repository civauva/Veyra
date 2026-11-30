namespace Veyra.Core.Flow;

/// <summary>
/// How telemetry moves through Veyra's ingestion right now (VEY-125, ADR 0045): who sends, how full each queue is,
/// what was refused, and how fast the writers store it. The Ingestion module measures it in memory; the Query module
/// reads it for the Data flow screen, neither referencing the other.
/// </summary>
/// <remarks>The figures start from zero when Veyra starts; nothing is stored.</remarks>
public interface IIngestionFlow
{
    /// <summary>Takes the figures as they are now. Never does I/O, so it answers at once.</summary>
    /// <returns>The figures.</returns>
    IngestionFlowSnapshot Snapshot();
}
