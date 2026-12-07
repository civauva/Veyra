namespace Veyra.Query.Overview.Api;

/// <summary>The alerts open now, counted as the home's needs attention counts them (ADR 0007).</summary>
/// <param name="Critical">The critical alerts.</param>
/// <param name="Warning">The warnings.</param>
/// <param name="Thing">
/// The thing the figure opens when it is red or amber (ADR 0058), as <c>kind:environment:name</c>; null when there
/// is none. It is the thing of the worst open alert.
/// </param>
public sealed record OpenAlertsFigureResponse(int Critical, int Warning, string? Thing);
