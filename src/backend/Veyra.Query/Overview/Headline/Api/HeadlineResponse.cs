namespace Veyra.Query.Overview.Headline.Api;

/// <summary>
/// The opening of the Overview in one read (ADR 0081): the verdict, the ring, whether it can be trusted, the problems,
/// what changed since the last look, and what is coming, for the person asking.
/// </summary>
/// <param name="At">When it was read.</param>
/// <param name="Since">The start of the changes: the person's last look, at most a day ago.</param>
/// <param name="Verdict">How things stand, in words.</param>
/// <param name="Ring">Every thing watched, for the ring.</param>
/// <param name="Trust">Whether the verdict can be trusted.</param>
/// <param name="Problems">The problem cards, worst first, at most two.</param>
/// <param name="Rest">The problems beyond the cards.</param>
/// <param name="Changes">What changed since the last look, newest first; null in Simple, where timelines are not shown.</param>
/// <param name="ComingUp">What is coming, nearest first: two at most in Simple, six in Advanced.</param>
public sealed record HeadlineResponse(
    DateTimeOffset At,
    DateTimeOffset Since,
    HeadlineVerdict Verdict,
    HeadlineRingResponse Ring,
    HeadlineTrustResponse Trust,
    IReadOnlyList<HeadlineProblemResponse> Problems,
    HeadlineRestResponse Rest,
    IReadOnlyList<HeadlineChangeResponse>? Changes,
    IReadOnlyList<HeadlineComingResponse> ComingUp);
