namespace Veyra.Core.Security;

/// <summary>
/// What one person hears of alerts through their own channel (ADR 0065): where to send it, when their night is, and
/// what they see. A person never hears of a block they cannot see, even one they follow.
/// </summary>
/// <param name="Id">The person's user ID.</param>
/// <param name="Email">
/// Their account's email address as it is now, read when a message goes, so a changed address takes effect at once.
/// </param>
/// <param name="DisplayName">The name the app shows for them.</param>
/// <param name="TimeZone">
/// The IANA time zone they picked, or <see langword="null"/> when they picked none; their quiet hours are read in it.
/// </param>
/// <param name="Enabled">Whether their account is on. A person whose account is off is sent nothing.</param>
/// <param name="Scope">The environments and blocks their teams let them see (ADR 0047).</param>
/// <param name="MayViewAlerts">Whether they may open Alerts; a person who may not hears nothing.</param>
public sealed record PersonAudience(
    Guid Id,
    string Email,
    string DisplayName,
    string? TimeZone,
    bool Enabled,
    ReadScope Scope,
    bool MayViewAlerts);
