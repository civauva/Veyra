using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Http;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;

namespace Veyra.Access.SingleSignOn;

/// <summary>
/// How Veyra talks to the single sign-on provider (VEY-13, ADR 0008): ASP.NET Core's OpenID Connect handler with the
/// authorization code flow and PKCE, set from the Settings screen and set again whenever the settings change.
/// </summary>
internal static class SingleSignOnSetup
{
    /// <summary>The handler's scheme.</summary>
    public const string Scheme = "Veyra.SingleSignOn";

    /// <summary>
    /// The short-lived cookie that carries what the provider vouched for from its callback to Veyra's own sign-in,
    /// which then starts a session as for a password (ADR 0011).
    /// </summary>
    public const string ExternalScheme = "Veyra.External";

    /// <summary>Where the provider sends the browser back, to register at the provider as the redirect URI.</summary>
    public const string CallbackPath = "/signin-oidc";

    /// <summary>How long the external cookie lives: long enough to finish the sign-in, no longer.</summary>
    public static readonly TimeSpan ExternalLifetime = TimeSpan.FromMinutes(5);

    // Stands in while single sign-on is not set up, so the handler, which looks at every request for its callback,
    // never fails a request for lack of a provider. Nothing can sign in through it: the start refuses first.
    private const string _unconfiguredClient = "veyra-single-sign-on-not-set-up";

    /// <summary>Sets the handler's options from the single sign-on settings.</summary>
    /// <param name="options">The handler's options.</param>
    /// <param name="settings">The settings as saved.</param>
    /// <param name="secure">Whether cookies must be <c>Secure</c>: everywhere but local development.</param>
    public static void Configure(OpenIdConnectOptions options, SingleSignOnOptions settings, bool secure)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(settings);

        options.SignInScheme = ExternalScheme;
        options.CallbackPath = CallbackPath;
        options.ResponseType = OpenIdConnectResponseType.Code;
        options.UsePkce = true;
        options.SaveTokens = false;
        options.GetClaimsFromUserInfoEndpoint = false;

        // The claims keep the provider's names (sub, email, roles), which the sign-in reads.
        options.MapInboundClaims = false;
        options.TokenValidationParameters.NameClaimType = "name";
        options.TokenValidationParameters.RoleClaimType = settings.RolesClaim;
        options.Scope.Clear();
        options.Scope.Add("openid");
        options.Scope.Add("profile");
        options.Scope.Add("email");

        var policy = secure ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
        options.CorrelationCookie.SecurePolicy = policy;
        options.NonceCookie.SecurePolicy = policy;

        if (string.IsNullOrWhiteSpace(settings.Authority) || string.IsNullOrWhiteSpace(settings.ClientId))
        {
            options.ClientId = _unconfiguredClient;
            options.Configuration = new OpenIdConnectConfiguration();

            return;
        }

        options.Authority = settings.Authority.Trim();
        options.ClientId = settings.ClientId.Trim();
        options.ClientSecret = string.IsNullOrWhiteSpace(settings.ClientSecret) ? null : settings.ClientSecret;
        options.RequireHttpsMetadata =
            !Uri.TryCreate(options.Authority, UriKind.Absolute, out var uri) || !uri.IsLoopback;
    }

    /// <summary>Whether single sign-on is set up well enough to start a sign-in or a test.</summary>
    /// <param name="settings">The settings as saved.</param>
    /// <returns><see langword="true"/> when the issuer URL and the client ID are set.</returns>
    public static bool IsSetUp(SingleSignOnOptions settings) =>
        settings is not null
        && !string.IsNullOrWhiteSpace(settings.Authority)
        && !string.IsNullOrWhiteSpace(settings.ClientId);
}
