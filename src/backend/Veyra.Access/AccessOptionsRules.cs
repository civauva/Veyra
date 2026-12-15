using Veyra.Core.Settings;

namespace Veyra.Access;

/// <summary>
/// What <see cref="AccessOptions"/> must meet, at startup and before the Settings screen saves a change.
/// </summary>
public sealed class AccessOptionsRules : OptionsRules<AccessOptions>
{
    /// <inheritdoc />
    protected override IEnumerable<(bool Holds, string Message)> Rules(AccessOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var sso = options.SingleSignOn;
        var ssoReady = sso.Enabled
            && !string.IsNullOrWhiteSpace(sso.Authority)
            && !string.IsNullOrWhiteSpace(sso.ClientId);

        // Without local sign-in and without single sign-on, nobody could sign in at all (ADR 0008).
        yield return (
            options.LocalSignInEnabled || ssoReady,
            "Veyra:Access:LocalSignInEnabled must stay on until single sign-on is set up, or nobody could sign in.");
        yield return (
            !sso.Enabled || (!string.IsNullOrWhiteSpace(sso.Authority) && !string.IsNullOrWhiteSpace(sso.ClientId)),
            "Single sign-on needs the provider's issuer URL and the application (client) ID before it is switched on.");
        yield return (
            string.IsNullOrWhiteSpace(sso.Authority) || SingleSignOn.SingleSignOnRules.IsIssuerUrl(sso.Authority),
            "Veyra:Access:SingleSignOn:Authority must be an https:// URL, such as "
            + "https://login.microsoftonline.com/<tenant ID>/v2.0.");
        yield return (
            SingleSignOn.SingleSignOnRules.Roles.Contains(sso.DefaultRole, StringComparer.Ordinal),
            "Veyra:Access:SingleSignOn:DefaultRole must be Viewer, Editor, Admin, or None.");
        yield return (
            !string.IsNullOrWhiteSpace(sso.RolesClaim),
            "Veyra:Access:SingleSignOn:RolesClaim names the claim that holds the roles, such as roles.");
        yield return (options.LockoutThreshold > 0, "Veyra:Access:LockoutThreshold must be greater than zero.");
        yield return (options.LockoutDuration >= TimeSpan.Zero, "Veyra:Access:LockoutDuration must not be negative.");
        yield return (options.MinimumPasswordLength >= 12, "Veyra:Access:MinimumPasswordLength must be at least 12.");
        yield return (options.SessionIdleTimeout > TimeSpan.Zero, "Veyra:Access:SessionIdleTimeout must be positive.");
        yield return (
            options.SessionLifetime >= options.SessionIdleTimeout,
            "Veyra:Access:SessionLifetime must be at least as long as Veyra:Access:SessionIdleTimeout.");
        yield return (options.KeyCacheDuration >= TimeSpan.Zero, "Veyra:Access:KeyCacheDuration must not be negative.");
        yield return (options.SetupTokenLifetime > TimeSpan.Zero, "Veyra:Access:SetupTokenLifetime must be positive.");
        yield return (
            options.SignInHistoryDays is >= 1 and <= 3650,
            "Veyra:Access:SignInHistoryDays must be between 1 and 3650.");
        yield return (
            Users.Looks.IsKnown(options.DefaultLook),
            $"Veyra:Access:DefaultLook must be one of: {string.Join(", ", Users.Looks.All)}.");
    }
}
