using System.ComponentModel.DataAnnotations;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Access.Api;

/// <summary>Whether first-run setup is still needed.</summary>
/// <param name="Required"><see langword="true"/> while no user exists.</param>
public sealed record SetupStatusResponse(bool Required);

/// <summary>Creates the first administrator with the token from the setup link.</summary>
/// <param name="Token">The token from the link in Veyra's log.</param>
/// <param name="Email">The administrator's email address.</param>
/// <param name="DisplayName">The name shown in the UI.</param>
/// <param name="Password">At least 12 characters.</param>
public sealed record SetupRequest(
    [Required] string Token,
    [Required, StringLength(254)] string Email,
    [StringLength(200)] string DisplayName,
    [Required] string Password);

/// <summary>Signs in with a local account.</summary>
/// <param name="Email">The email address.</param>
/// <param name="Password">The password.</param>
public sealed record SignInRequest([Required] string Email, [Required] string Password);

/// <summary>The signed-in user.</summary>
/// <param name="Id">The user's ID.</param>
/// <param name="Email">The email address.</param>
/// <param name="DisplayName">The name shown in the UI.</param>
/// <param name="Role">What the user may do.</param>
/// <param name="TimeZone">The IANA time zone the user picked, or <see langword="null"/> for the browser's.</param>
/// <param name="Look">The look the user picked, the default look, and whether people may pick (ADR 0021).</param>
public sealed record SessionResponse(
    Guid Id,
    string Email,
    string DisplayName,
    VeyraRole Role,
    string? TimeZone,
    LookResponse Look)
{
    /// <summary>Whether the user may read the audit trail: an Admin, or someone an Admin named (ADR 0041).</summary>
    public bool MayReadAudit { get; init; }

    /// <summary>What the user may see and do (ADR 0047), for the menu and the screens.</summary>
    public AccessSummaryResponse? Access { get; init; }

    /// <summary>Whether dashboards show the panels that have nothing in the range; hidden by default (ADR 0054).</summary>
    public bool ShowEmptyPanels { get; init; }

    /// <summary>
    /// Whether a list opened from the menu that holds only one item opens that item's page instead; off by default
    /// (VEY-202).
    /// </summary>
    public bool OpenOnlyItem { get; init; }

    /// <summary>
    /// The things the user pinned to the menu, by their IDs (<c>kind:environment:name</c>), in the order pinned, at
    /// most 10 (ADR 0058).
    /// </summary>
    public IReadOnlyList<string> Pins { get; init; } = [];

    /// <summary>During View as: the Admin who previews; the rest of the answer is the person previewed.</summary>
    public PreviewByResponse? PreviewBy { get; init; }
}

/// <summary>The Admin behind a View as preview (ADR 0047).</summary>
/// <param name="Id">The Admin's ID.</param>
/// <param name="DisplayName">The Admin's name.</param>
public sealed record PreviewByResponse(Guid Id, string DisplayName);

/// <summary>
/// The look of the web app for the signed-in user (ADR 0021). The app shows <paramref name="Chosen"/> when
/// <paramref name="MayChoose"/> is true and a look is chosen, and <paramref name="Default"/> otherwise.
/// </summary>
/// <param name="Chosen">
/// The look the user picked, such as <c>console</c>, or <see langword="null"/>. It stays saved while an Admin has set
/// one look for everyone, so it comes back when choosing is on again.
/// </param>
/// <param name="Default">The look for everyone who has not picked one, set by an Admin.</param>
/// <param name="MayChoose">Whether people may pick their own look.</param>
public sealed record LookResponse(string? Chosen, string Default, bool MayChoose);

/// <summary>The token to send in the antiforgery header on requests that change state.</summary>
/// <param name="Token">The request token. Fetch a new one after signing in.</param>
public sealed record AntiforgeryResponse(string Token);

/// <summary>Changes the signed-in user's own password.</summary>
/// <param name="CurrentPassword">The password the user has now.</param>
/// <param name="NewPassword">At least 12 characters.</param>
public sealed record ChangePasswordRequest(
    [Required] string CurrentPassword,
    [Required] string NewPassword);

/// <summary>A user, as administrators see it.</summary>
/// <param name="Id">The user's ID.</param>
/// <param name="Email">The email address.</param>
/// <param name="DisplayName">The name shown in the UI.</param>
/// <param name="Role">What the user may do.</param>
/// <param name="Disabled">Whether the user is blocked from signing in.</param>
/// <param name="CreatedAt">When the user was created.</param>
/// <param name="LastSignInAt">When the user last signed in, or <see langword="null"/> if never.</param>
/// <param name="LockedUntil">When a lock after wrong attempts ends, or <see langword="null"/> when not locked.</param>
/// <param name="SecondFactorSince">When the second factor was switched on, or <see langword="null"/>.</param>
/// <param name="ActiveSessions">How many browsers are signed in now.</param>
/// <param name="LastActiveAt">The newest activity of any session, or <see langword="null"/>.</param>
public sealed record UserResponse(
    Guid Id,
    string Email,
    string DisplayName,
    VeyraRole Role,
    bool Disabled,
    DateTimeOffset CreatedAt,
    DateTimeOffset? LastSignInAt,
    DateTimeOffset? LockedUntil,
    DateTimeOffset? SecondFactorSince,
    int ActiveSessions,
    DateTimeOffset? LastActiveAt)
{
    /// <summary>Whether they may read the audit trail besides the Admins (ADR 0041).</summary>
    public bool Auditor { get; init; }
}

/// <summary>Creates a local user.</summary>
/// <param name="Email">The email address the person signs in with.</param>
/// <param name="DisplayName">The name shown in the UI.</param>
/// <param name="Role">What the user may do.</param>
/// <param name="Password">The initial password, at least 12 characters.</param>
/// <param name="Teams">The teams to put them in (ADR 0047); none leaves them seeing nothing until they join one.</param>
public sealed record CreateUserRequest(
    [Required, StringLength(254)] string Email,
    [StringLength(200)] string DisplayName,
    VeyraRole Role,
    [Required] string Password,
    IReadOnlyList<Guid>? Teams = null);

/// <summary>Changes a user's role or disabled flag. Fields left out stay as they are.</summary>
/// <param name="Role">The new role.</param>
/// <param name="Disabled">Whether the user is blocked from signing in. Switching off ends every session.</param>
/// <param name="Auditor">Whether they may read the audit trail besides the Admins (ADR 0041).</param>
public sealed record UpdateUserRequest(
    VeyraRole? Role,
    bool? Disabled,
    bool? Auditor = null);

/// <summary>An ingestion key, without its secret.</summary>
/// <param name="Id">The key's ID.</param>
/// <param name="Name">What the key is for.</param>
/// <param name="DisplayPrefix">The start of the key, for example <c>vyk_AbCdEfGh</c>.</param>
/// <param name="Environments">The environments the key may send data for; <see langword="null"/> means all.</param>
/// <param name="CreatedAt">When the key was created.</param>
/// <param name="ExpiresAt">When the key stops working by itself.</param>
/// <param name="RevokedAt">When the key was revoked.</param>
/// <param name="LastUsedAt">When a sender last presented the key.</param>
/// <param name="MinimumLevel">
/// The level below which its lines are dropped as they arrive (ADR 0060 section 7); null keeps every level.
/// </param>
public sealed record IngestionKeyResponse(
    Guid Id,
    string Name,
    string DisplayPrefix,
    IReadOnlyList<string>? Environments,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ExpiresAt,
    DateTimeOffset? RevokedAt,
    DateTimeOffset? LastUsedAt,
    LogSeverity? MinimumLevel = null);

/// <summary>Sets an ingestion key's minimum level (ADR 0060 section 7).</summary>
/// <param name="Level">Lines below it are dropped as they arrive; null keeps every level.</param>
public sealed record IngestionKeyMinimumLevelRequest(LogSeverity? Level);

/// <summary>Creates an ingestion key.</summary>
/// <param name="Name">What the key is for, for example <c>web-01 collector</c>.</param>
/// <param name="Environments">The environments the key may send data for; leave out for all.</param>
/// <param name="ExpiresAt">When the key stops working by itself; leave out for never.</param>
public sealed record CreateIngestionKeyRequest(
    [Required, StringLength(200)] string Name,
    IReadOnlyList<string>? Environments,
    DateTimeOffset? ExpiresAt);

/// <summary>A new ingestion key with its secret. The secret is never shown again.</summary>
/// <param name="Id">The key's ID.</param>
/// <param name="Name">What the key is for.</param>
/// <param name="DisplayPrefix">The start of the key, for example <c>vyk_AbCdEfGh</c>.</param>
/// <param name="Environments">The environments the key may send data for; <see langword="null"/> means all.</param>
/// <param name="ExpiresAt">When the key stops working by itself.</param>
/// <param name="Secret">The full key to configure in the sender.</param>
public sealed record CreatedIngestionKeyResponse(
    Guid Id,
    string Name,
    string DisplayPrefix,
    IReadOnlyList<string>? Environments,
    DateTimeOffset? ExpiresAt,
    string Secret);
