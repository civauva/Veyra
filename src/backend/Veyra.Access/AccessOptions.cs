namespace Veyra.Access;

/// <summary>
/// Settings of the Access module, bound from the <c>Veyra:Access</c> section. The defaults are the values decided in
/// ADR 0008.
/// </summary>
public sealed class AccessOptions
{
    /// <summary>
    /// Whether people may sign in with a local email and password. Turn it off once single sign-on works.
    /// </summary>
    public bool LocalSignInEnabled { get; set; } = true;

    /// <summary>
    /// Whether AI agents may read Veyra over MCP with their agent keys (ADR 0084). Off until an Admin turns it on;
    /// turning it off refuses every key at once.
    /// </summary>
    public bool AiAccessEnabled { get; set; }

    /// <summary>How long a session stays valid without activity.</summary>
    public TimeSpan SessionIdleTimeout { get; set; } = TimeSpan.FromHours(8);

    /// <summary>
    /// How long a session lasts at most, however active (ADR 0011). A stolen session cookie that is kept busy would
    /// otherwise never end.
    /// </summary>
    public TimeSpan SessionLifetime { get; set; } = TimeSpan.FromDays(30);

    /// <summary>The shortest password a local account may have.</summary>
    public int MinimumPasswordLength { get; set; } = 12;

    /// <summary>How many failed sign-ins in a row lock an account.</summary>
    public int LockoutThreshold { get; set; } = 5;

    /// <summary>How long a locked account stays locked.</summary>
    public TimeSpan LockoutDuration { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>
    /// How long a valid ingestion key is remembered without asking the database. A revoked key keeps working for at
    /// most this long.
    /// </summary>
    public TimeSpan KeyCacheDuration { get; set; } = TimeSpan.FromSeconds(30);

    /// <summary>How long the one-time setup link for the first administrator stays valid.</summary>
    public TimeSpan SetupTokenLifetime { get; set; } = TimeSpan.FromHours(24);

    /// <summary>
    /// How many days sign-in attempts and ended sessions are kept (ADR 0011). They hold addresses, which are personal
    /// data, so they are not kept longer than an Admin needs to look back after an incident.
    /// </summary>
    public int SignInHistoryDays { get; set; } = 90;

    /// <summary>
    /// The look of the web app for people who have not picked one, and for everyone while
    /// <see cref="PeopleChooseLook"/> is off (ADR 0021). Console since it is complete (ADR 0029); an installation that
    /// saved Forecast keeps it, because a saved value overrides this default.
    /// </summary>
    public string DefaultLook { get; set; } = Users.Looks.Console;

    /// <summary>Whether people may pick their own look. When off, everyone sees <see cref="DefaultLook"/>.</summary>
    public bool PeopleChooseLook { get; set; } = true;

    /// <summary>
    /// The last way back in (ADR 0011): an email whose second factor Veyra removes at startup, for the only Admin who
    /// lost both phone and recovery codes. Set it, restart, sign in, and take it out again.
    /// </summary>
    public string? RemoveSecondFactor { get; set; }

    /// <summary>
    /// Single sign-on through an OpenID Connect provider, Microsoft Entra ID first (VEY-13, ADR 0008). Off until an
    /// Admin sets it up; local sign-in keeps working beside it.
    /// </summary>
    public SingleSignOn.SingleSignOnOptions SingleSignOn { get; set; } = new();
}
