namespace Veyra.Query.Overview.Api;

/// <summary>How the services stand, as the Services list's header counts them (ADR 0022).</summary>
/// <param name="Healthy">How many have no open alert, silent ones included.</param>
/// <param name="Total">How many services are known.</param>
/// <param name="Critical">How many have a critical alert open.</param>
/// <param name="Warning">How many have a warning open and no critical.</param>
/// <param name="Silent">How many sent no metrics for longer than <c>Veyra:Query:SilentAfterServices</c>.</param>
/// <param name="Thing">
/// The thing the figure opens when it is red or amber (ADR 0058), as <c>kind:environment:name</c>; null when there
/// is none. It is the worst service, the first with a critical alert or else with a warning.
/// </param>
public sealed record ServicesFigureResponse(int Healthy, int Total, int Critical, int Warning, int Silent, string? Thing);
