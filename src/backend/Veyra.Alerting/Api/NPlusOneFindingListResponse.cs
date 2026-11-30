namespace Veyra.Alerting.Api;

/// <summary>A service's stored N+1 findings in a window (VEY-99, ADR 0039).</summary>
/// <param name="Kept">
/// Whether findings are kept now; when not, the screen says where to turn them on, as nothing new is found.
/// </param>
/// <param name="Findings">Those still found first, then the newest.</param>
public sealed record NPlusOneFindingListResponse(bool Kept, IReadOnlyList<NPlusOneFindingResponse> Findings);
