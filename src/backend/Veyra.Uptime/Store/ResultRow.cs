namespace Veyra.Uptime.Store;

/// <summary>One run of a check, or one event of a Windows service.</summary>
/// <param name="At">When it ran, or when Windows wrote the event.</param>
/// <param name="Ok">Whether the target answered as expected.</param>
/// <param name="Ms">How long the target took to answer, in milliseconds; <see langword="null"/> when unknown.</param>
/// <param name="Detail">What went wrong, or what the service did.</param>
internal sealed record ResultRow(DateTimeOffset At, bool Ok, int? Ms, string? Detail);
