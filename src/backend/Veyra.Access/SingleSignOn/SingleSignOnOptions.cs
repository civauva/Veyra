namespace Veyra.Access.SingleSignOn;

/// <summary>
/// Single sign-on through an OpenID Connect provider, Microsoft Entra ID first (VEY-13, ADR 0008), bound from
/// <c>Veyra:Access:SingleSignOn</c> and edited by Admins on the Settings screen (ADR 0017).
/// </summary>
/// <remarks>
/// Local accounts keep working beside it, so a wrong setting never locks the Admins out. A person is identified by the
/// provider's issuer and subject; their first sign-in creates their Veyra user, and every sign-in sets their role from
/// <see cref="RolesClaim"/>.
/// </remarks>
public sealed class SingleSignOnOptions
{
    /// <summary>Whether the sign-in page offers the provider. Off by default.</summary>
    public bool Enabled { get; set; }

    /// <summary>The provider's name on the sign-in button: "Sign in with Microsoft".</summary>
    public string Name { get; set; } = "Microsoft";

    /// <summary>
    /// The provider's issuer URL, which serves <c>/.well-known/openid-configuration</c>. For Entra ID,
    /// <c>https://login.microsoftonline.com/{tenant ID}/v2.0</c>.
    /// </summary>
    public string? Authority { get; set; }

    /// <summary>The application (client) ID registered with the provider.</summary>
    public string? ClientId { get; set; }

    /// <summary>The client secret, stored encrypted and never returned.</summary>
    public string? ClientSecret { get; set; }

    /// <summary>The claim that holds the person's roles or groups: <c>roles</c> for Entra ID app roles.</summary>
    public string RolesClaim { get; set; } = "roles";

    /// <summary>
    /// The claim that holds the groups a person is in, which teams can follow (ADR 0047): <c>groups</c> for Entra ID.
    /// </summary>
    public string GroupsClaim { get; set; } = "groups";

    /// <summary>The claim values, separated by commas, that make a person an Admin.</summary>
    public string AdminValues { get; set; } = "Veyra.Admin";

    /// <summary>The claim values, separated by commas, that make a person an Editor.</summary>
    public string EditorValues { get; set; } = "Veyra.Editor";

    /// <summary>The claim values, separated by commas, that make a person a Viewer.</summary>
    public string ViewerValues { get; set; } = "Veyra.Viewer";

    /// <summary>
    /// Whether a person's first sign-in through the provider takes over the Veyra account with the same email, which
    /// then signs in through the provider too. Off by default. Even when on, only an email the provider marks as
    /// verified (<c>email_verified</c>) matches, and never an Admin's account or one with a second factor, which a
    /// takeover would bypass (VEY-246). Otherwise such a person is refused until an Admin removes the account.
    /// </summary>
    public bool MatchByEmail { get; set; }

    /// <summary>
    /// The role of a person whose claim matches none of the values: <c>Viewer</c>, <c>Editor</c>, <c>Admin</c>, or
    /// <c>None</c>, which refuses them.
    /// </summary>
    public string DefaultRole { get; set; } = "Viewer";
}
