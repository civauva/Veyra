namespace Veyra.Query.Home;

/// <summary>
/// How many blocks are in each state, for the master lights.
/// </summary>
/// <param name="Critical">Blocks with a critical alert open.</param>
/// <param name="Warning">Blocks with a warning open and no critical.</param>
/// <param name="Ok">Blocks without an open alert.</param>
/// <param name="Unknown">Blocks whose data stopped arriving. Always 0 in this version.</param>
public sealed record HealthCountsResponse(int Critical, int Warning, int Ok, int Unknown);
