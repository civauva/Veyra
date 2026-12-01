namespace Veyra.Uptime.Api;

/// <summary>One check with its response time over the range.</summary>
/// <param name="Check">The check, with its uptime over the range.</param>
/// <param name="StepSeconds">The length of one step of the response time, in seconds.</param>
/// <param name="ResponseTimes">The steps that hold runs, oldest first.</param>
/// <param name="Outages">How many outages overlap the range.</param>
public sealed record CheckDetailResponse(
    CheckResponse Check,
    int StepSeconds,
    IReadOnlyList<ResponseTimeResponse> ResponseTimes,
    int Outages);
