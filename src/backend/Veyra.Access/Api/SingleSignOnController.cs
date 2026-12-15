using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Access.Sessions;
using Veyra.Access.SingleSignOn;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>
/// Single sign-on through the identity provider (VEY-13, ADR 0008): whether the sign-in page offers it, the start of a
/// sign-in, its end, which starts a session as a password does, and an Admin's test that signs nobody in.
/// </summary>
[ApiController]
[Route("api/v1/session/provider")]
public sealed class SingleSignOnController : ControllerBase
{
    private readonly ProviderSignIn _signIn;

    private readonly SessionService _sessions;

    private readonly SingleSignOnTests _tests;

    private readonly IOptionsMonitor<AccessOptions> _options;

    /// <summary>Creates the controller. The Access module builds it, so its services can stay internal.</summary>
    /// <param name="signIn">Signs a person in from what the provider vouched for.</param>
    /// <param name="sessions">Starts the session.</param>
    /// <param name="tests">Keeps each Admin's latest test.</param>
    /// <param name="options">The single sign-on settings.</param>
    internal SingleSignOnController(
        ProviderSignIn signIn,
        SessionService sessions,
        SingleSignOnTests tests,
        IOptionsMonitor<AccessOptions> options)
    {
        _signIn = signIn;
        _sessions = sessions;
        _tests = tests;
        _options = options;
    }

    /// <summary>Whether the sign-in page offers single sign-on, and the provider's name on its button.</summary>
    /// <returns>The offer.</returns>
    [HttpGet]
    [AllowAnonymous]
    public SingleSignOnOfferResponse Get()
    {
        var settings = _options.CurrentValue.SingleSignOn;

        return new SingleSignOnOfferResponse(settings.Enabled && SingleSignOnSetup.IsSetUp(settings), settings.Name);
    }

    /// <summary>Sends the browser to the provider to sign in; it comes back to <see cref="CompleteAsync"/>.</summary>
    /// <param name="returnUrl">Where in Veyra to go afterwards: a path, such as <c>/logs</c>.</param>
    /// <returns>The redirect to the provider, or back to the sign-in page when single sign-on is off.</returns>
    [HttpGet("start")]
    [AllowAnonymous]
    [RequireHttpsForSession]
    public IActionResult Start([FromQuery] string? returnUrl)
    {
        var settings = _options.CurrentValue.SingleSignOn;

        if (!settings.Enabled || !SingleSignOnSetup.IsSetUp(settings))
        {
            return Redirect("/?sso=off");
        }

        var back = $"/api/v1/session/provider/complete?returnUrl={Uri.EscapeDataString(Local(returnUrl))}";

        return Challenge(new AuthenticationProperties { RedirectUri = back }, SingleSignOnSetup.Scheme);
    }

    /// <summary>
    /// Ends a sign-in: reads what the provider vouched for, finds or creates the person, starts their session, and goes
    /// where they were going. A refusal goes back to the sign-in page, which says why.
    /// </summary>
    /// <param name="returnUrl">Where in Veyra to go.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The redirect.</returns>
    [HttpGet("complete")]
    [AllowAnonymous]
    [RequireHttpsForSession]
    public async Task<IActionResult> CompleteAsync([FromQuery] string? returnUrl, CancellationToken cancellationToken)
    {
        var identity = await ReadExternalAsync();

        if (identity is null)
        {
            return Redirect("/?sso=failed");
        }

        var result = await _signIn.SignInAsync(identity, SignInClient.From(HttpContext), cancellationToken);

        if (result.User is not { } user)
        {
            return Redirect($"/?sso={Uri.EscapeDataString(result.Problem ?? "failed")}");
        }

        var session = await _sessions.StartAsync(
            user.Id,
            SessionMethod.Provider,
            SignInClient.From(HttpContext),
            cancellationToken);
        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            SessionPrincipal.Create(user, session.Id));

        return Redirect(Local(returnUrl));
    }

    /// <summary>
    /// Starts a test sign-in for an Admin: the same round trip to the provider, which signs nobody in and stores
    /// nobody, and works while single sign-on is still off. It comes back to the Settings screen.
    /// </summary>
    /// <returns>The redirect to the provider, or to Settings when the provider is not set up.</returns>
    [HttpGet("test")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [RequireHttpsForSession]
    public IActionResult Test()
    {
        if (!SingleSignOnSetup.IsSetUp(_options.CurrentValue.SingleSignOn))
        {
            return Redirect("/settings?section=Security&ssoTest=not-set-up");
        }

        return Challenge(
            new AuthenticationProperties { RedirectUri = "/api/v1/session/provider/tested" },
            SingleSignOnSetup.Scheme);
    }

    /// <summary>Ends a test sign-in: keeps what it would come to for the Admin, and goes back to Settings.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The redirect to Settings.</returns>
    [HttpGet("tested")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    public async Task<IActionResult> TestedAsync(CancellationToken cancellationToken)
    {
        var identity = await ReadExternalAsync();

        if (identity is null)
        {
            return Redirect("/settings?section=Security&ssoTest=failed");
        }

        var result = await _signIn.PreviewAsync(identity, cancellationToken);
        _tests.Keep(User.UserId(), SingleSignOnTestResponse.From(identity, result, _options.CurrentValue.SingleSignOn));

        return Redirect("/settings?section=Security&ssoTest=done");
    }

    /// <summary>The Admin's latest test: who the provider said signed in, and what Veyra would make of it.</summary>
    /// <returns>The test, or 204 when there is none in the last ten minutes.</returns>
    [HttpGet("test-result")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<SingleSignOnTestResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public IActionResult TestResult() =>
        _tests.Latest(User.UserId()) is { } test ? Ok(test) : NoContent();

    // What the provider vouched for, read once: the external cookie is gone afterwards.
    private async Task<ProviderIdentity?> ReadExternalAsync()
    {
        var external = await HttpContext.AuthenticateAsync(SingleSignOnSetup.ExternalScheme);
        await HttpContext.SignOutAsync(SingleSignOnSetup.ExternalScheme);

        if (!external.Succeeded || external.Principal is not { } principal)
        {
            return null;
        }

        var subject = principal.FindFirst("sub");

        if (subject is null || string.IsNullOrEmpty(subject.Value))
        {
            return null;
        }

        var rolesClaim = _options.CurrentValue.SingleSignOn.RolesClaim;
        var groupsClaim = _options.CurrentValue.SingleSignOn.GroupsClaim;

        return new ProviderIdentity(
            subject.Issuer,
            subject.Value,
            principal.FindFirstValue("email") ?? principal.FindFirstValue("preferred_username"),
            principal.FindFirstValue("name"),
            principal.FindAll(rolesClaim).Select(claim => claim.Value).ToList())
        {
            Groups = [.. principal.FindAll(groupsClaim).Select(claim => claim.Value).Distinct(StringComparer.Ordinal)],

            // preferred_username names a new person who has no email claim; it never vouches for an address.
            EmailVerified = EmailVerified(principal),
        };
    }

    // Only a provider's own word that the person owns the email lets it match an account (see ProviderSignIn).
    private static bool EmailVerified(ClaimsPrincipal principal) =>
        principal.FindFirstValue("email") is { Length: > 0 }
        && string.Equals(principal.FindFirstValue("email_verified"), "true", StringComparison.OrdinalIgnoreCase);

    private static string Local(string? returnUrl) => ReturnPaths.Local(returnUrl);
}
