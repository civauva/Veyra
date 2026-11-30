namespace Veyra.Query.Queries.Advice;

/// <summary>An index SQL Server noted as missing while it compiled the plan (ADR 0044).</summary>
/// <param name="Table">The table.</param>
/// <param name="Keys">The key columns: those compared with equality first, then the others.</param>
/// <param name="Includes">The columns to include.</param>
/// <param name="Impact">SQL Server's estimated gain, in percent of the statement's cost.</param>
internal sealed record PlanMissingIndex(
    PlanTable Table,
    IReadOnlyList<string> Keys,
    IReadOnlyList<string> Includes,
    double Impact);
