using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Veyra.Access.Pins;
using Veyra.Access.SecondFactor;
using Veyra.Access.Sessions;
using Veyra.Access.Users;
using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Access.Api;

/// <summary>
/// The signed-in person's own account: what Veyra knows about it, the second factor, and where it is signed in
/// (ADR 0011). Changing the password stays at <c>PUT /api/v1/session/password</c>.
/// </summary>
[ApiController]
[Route("api/v1/account")]
[Authorize]
[AccessErrors]
public sealed class AccountController : ControllerBase
{
    private const int _signInsShown = 20;

    private readonly UserDirectory _directory;
    private readonly UserService _users;
    private readonly SignInService _signIn;
    private readonly SecondFactorService _secondFactor;
    private readonly SessionService _sessions;
    private readonly PinStore _pins;

    internal AccountController(
        UserDirectory directory,
        UserService users,
        SignInService signIn,
        SecondFactorService secondFactor,
        SessionService sessions,
        PinStore pins)
    {
        _directory = directory;
        _users = users;
        _signIn = signIn;
        _secondFactor = secondFactor;
        _sessions = sessions;
        _pins = pins;
    }

    /// <summary>Returns the account, its second factor, its sessions, and its latest sign-ins.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The account.</returns>
    /// <response code="200">The account.</response>
    [HttpGet]
    [ProducesResponseType<AccountResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAsync(CancellationToken cancellationToken)
    {
        if (await _directory.DetailAsync(User.UserId(), cancellationToken) is not { } detail)
        {
            return Unauthorized();
        }

        var user = detail.User;

        return Ok(new AccountResponse(
            user.Id,
            user.Email,
            user.DisplayName,
            user.Role,
            user.CreatedAt,
            user.LastSignInAt,
            user.PasswordHash is not null,
            AccessResponses.SecondFactor(detail.SecondFactor),
            detail.SecondFactorRequired,
            [.. detail.Sessions.Select(one => AccessResponses.SessionInfo(one, User.SessionId()))],
            [.. detail.SignIns.Take(_signInsShown).Select(AccessResponses.SignIn)],
            user.TimeZone));
    }

    /// <summary>
    /// Sets the time zone every screen shows the person's times in (VEY-22), or clears it so the browser's is used.
    /// </summary>
    /// <param name="request">The zone.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The zone is kept.</response>
    /// <response code="400">The name is not an IANA time zone.</response>
    [HttpPut("time-zone")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SetTimeZoneAsync(TimeZoneRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        return await _users.SetTimeZoneAsync(User.UserId(), request.TimeZone, cancellationToken)
            ? NoContent()
            : Problem(
                title: "The time zone must be an IANA name, such as Europe/Berlin.",
                statusCode: StatusCodes.Status400BadRequest);
    }

    /// <summary>
    /// Sets whether the person's dashboards hide the panels that have nothing in the range, or show them all (ADR 0054).
    /// One choice for every dashboard page, so it follows the person to any browser.
    /// </summary>
    /// <param name="request">The choice.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The choice is kept.</response>
    [HttpPut("panels")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> SetEmptyPanelsAsync(EmptyPanelsRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        return await _users.SetShowEmptyPanelsAsync(User.UserId(), request.ShowEmpty, cancellationToken)
            ? NoContent()
            : Unauthorized();
    }

    /// <summary>
    /// When the person last looked at the Overview (ADR 0081): the Overview reads it as it opens, so its timeline shows
    /// what changed since then, and marks the new look once the person has stayed a while.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The time, null when they never looked.</returns>
    /// <response code="200">The last look.</response>
    [HttpGet("overview-seen")]
    [ProducesResponseType<OverviewSeenResponse>(StatusCodes.Status200OK)]
    public async Task<OverviewSeenResponse> GetOverviewSeenAsync(CancellationToken cancellationToken) =>
        new(await _users.GetOverviewSeenAsync(User.UserId(), cancellationToken));

    /// <summary>Marks that the person looked at the Overview now (ADR 0081), by the server's clock.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The look is kept.</response>
    [HttpPut("overview-seen")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> MarkOverviewSeenAsync(CancellationToken cancellationToken) =>
        await _users.MarkOverviewSeenAsync(User.UserId(), cancellationToken) ? NoContent() : Unauthorized();

    /// <summary>
    /// Sets whether a list opened from the menu that holds only one item, such as the only database server, opens that
    /// item's page instead (VEY-202). One choice for every list, so it follows the person to any browser.
    /// </summary>
    /// <param name="request">The choice.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The choice is kept.</response>
    [HttpPut("only-item")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> SetOnlyItemAsync(OnlyItemRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        return await _users.SetOpenOnlyItemAsync(User.UserId(), request.Open, cancellationToken)
            ? NoContent()
            : Unauthorized();
    }

    /// <summary>
    /// Pins a thing to the person's menu (ADR 0058), after the things pinned before. Pinning a thing pinned already
    /// keeps it where it is. The session answers the pins as <c>pins</c>.
    /// </summary>
    /// <param name="thing">
    /// The thing's ID, <c>kind:environment:name</c>, at most 400 characters; the kind is <c>service</c>,
    /// <c>database</c>, <c>host</c>, <c>container</c>, <c>job</c>, or <c>check</c>. Whether the thing exists is not
    /// checked, so a pin outlives a thing that is gone until its person unpins it.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The thing is pinned.</response>
    /// <response code="400">The ID is not a thing's.</response>
    /// <response code="409">Ten things are pinned already.</response>
    [HttpPut("pins/{**thing}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> PinAsync(string thing, CancellationToken cancellationToken)
    {
        thing = Unescaped(thing);

        if (!ThingIds.TryParse(thing, out _))
        {
            return NotAThing();
        }

        return await _pins.PinAsync(User.UserId(), thing, cancellationToken) switch
        {
            PinChange.Pinned => NoContent(),
            PinChange.Full => Problem(
                title: $"{PinStore.MaxPins} things are pinned already. Unpin one to pin another.",
                statusCode: StatusCodes.Status409Conflict),
            _ => Unauthorized(),
        };
    }

    /// <summary>Unpins a thing from the person's menu (ADR 0058); nothing changes when it was not pinned.</summary>
    /// <param name="thing">The thing's ID, as it was pinned.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The thing is not pinned.</response>
    /// <response code="400">The ID is not a thing's.</response>
    [HttpDelete("pins/{**thing}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> UnpinAsync(string thing, CancellationToken cancellationToken)
    {
        thing = Unescaped(thing);

        if (!ThingIds.TryParse(thing, out _))
        {
            return NotAThing();
        }

        await _pins.UnpinAsync(User.UserId(), thing, cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// Sets the look of the app the person sees (ADR 0021), or clears it so the default look is used. Refused while an
    /// Admin has set one look for everyone.
    /// </summary>
    /// <param name="request">The look.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The look is kept.</response>
    /// <response code="400">The value is not one of the looks.</response>
    /// <response code="403">An Admin has set one look for everyone.</response>
    [HttpPut("look")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> SetLookAsync(LookRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        return await _users.SetLookAsync(User.UserId(), request.Look, cancellationToken) switch
        {
            LookChange.Kept => NoContent(),
            LookChange.UnknownLook => Problem(title: Looks.Unknown, statusCode: StatusCodes.Status400BadRequest),
            LookChange.NotAllowed => Problem(
                title: "An Admin has set one look for everyone.",
                statusCode: StatusCodes.Status403Forbidden),
            _ => Unauthorized(),
        };
    }

    /// <summary>Starts setting up a second factor. It is not asked for until a code confirms it.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The secret and its address, shown once.</returns>
    /// <response code="200">The secret.</response>
    /// <response code="409">A second factor is already on.</response>
    [HttpPost("second-factor")]
    [ProducesResponseType<SecondFactorSetupResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> StartSetupAsync(CancellationToken cancellationToken)
    {
        if (await CurrentUserAsync(cancellationToken) is not { } user)
        {
            return Unauthorized();
        }

        return await _secondFactor.StartSetupAsync(user, cancellationToken) is { } setup
            ? Ok(new SecondFactorSetupResponse(setup.Secret, setup.Uri))
            : Problem(title: "Two-factor sign-in is already on.", statusCode: StatusCodes.Status409Conflict);
    }

    /// <summary>
    /// Switches the second factor on with a working code. Every other browser is signed out; this one stays.
    /// </summary>
    /// <param name="request">The code the app shows now.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The recovery codes, shown once.</returns>
    /// <response code="200">It is on, with the recovery codes.</response>
    /// <response code="400">The code is wrong, or no setup was started.</response>
    [HttpPost("second-factor/confirm")]
    [Consumes("application/json")]
    [ProducesResponseType<RecoveryCodesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ConfirmSetupAsync(
        SecondFactorCodeRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await CurrentUserAsync(cancellationToken) is not { } user)
        {
            return Unauthorized();
        }

        var codes = await _secondFactor.ConfirmSetupAsync(
            user,
            request.Code,
            User.SessionId(),
            cancellationToken);

        return codes is not null
            ? Ok(new RecoveryCodesResponse(codes))
            : Problem(
                title: "The code is wrong. Try the one your app shows now.",
                statusCode: StatusCodes.Status400BadRequest);
    }

    /// <summary>Replaces the recovery codes with ten new ones. Needs the password again.</summary>
    /// <param name="request">The current password.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The new codes, shown once.</returns>
    /// <response code="200">The new codes.</response>
    /// <response code="400">The password is wrong.</response>
    /// <response code="409">Two-factor sign-in is not on.</response>
    /// <response code="429">Too many password attempts from this address. Wait a minute.</response>
    [HttpPost("second-factor/recovery-codes")]
    [EnableRateLimiting(AccessServiceCollectionExtensions.SignInRateLimitPolicy)]
    [Consumes("application/json")]
    [ProducesResponseType<RecoveryCodesResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ReplaceRecoveryCodesAsync(
        PasswordConfirmationRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await CurrentUserAsync(cancellationToken) is not { } user)
        {
            return Unauthorized();
        }

        if (!await _signIn.ConfirmPasswordAsync(
            user.Id,
            request.Password,
            SignInClient.From(HttpContext),
            cancellationToken))
        {
            return WrongPassword();
        }

        var codes = await _secondFactor.ReplaceRecoveryCodesAsync(user, User.SessionId(), cancellationToken);

        return Ok(new RecoveryCodesResponse(codes));
    }

    /// <summary>Switches the second factor off. Needs the password again; refused when an Admin requires it.</summary>
    /// <param name="request">The current password.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">It is off.</response>
    /// <response code="400">The password is wrong.</response>
    /// <response code="409">An Admin requires a second factor of this account.</response>
    /// <response code="429">Too many password attempts from this address. Wait a minute.</response>
    [HttpPost("second-factor/off")]
    [EnableRateLimiting(AccessServiceCollectionExtensions.SignInRateLimitPolicy)]
    [Consumes("application/json")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SwitchOffAsync(
        PasswordConfirmationRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (await CurrentUserAsync(cancellationToken) is not { } user)
        {
            return Unauthorized();
        }

        if (!await _signIn.ConfirmPasswordAsync(
            user.Id,
            request.Password,
            SignInClient.From(HttpContext),
            cancellationToken))
        {
            return WrongPassword();
        }

        await _secondFactor.SwitchOffAsync(user, User.SessionId(), cancellationToken);

        return NoContent();
    }

    /// <summary>Ends one of the person's own sessions, for example on a lost phone.</summary>
    /// <param name="id">The session ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The session ended.</response>
    /// <response code="404">No open session of this person has that ID.</response>
    [HttpDelete("sessions/{id}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EndSessionAsync(string id, CancellationToken cancellationToken) =>
        await _sessions.EndAsync(User.UserId(), id, User.UserId(), cancellationToken) ? NoContent() : NotFound();

    /// <summary>Ends every other session of the person; this one stays.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>How many sessions ended.</returns>
    /// <response code="200">The number of ended sessions.</response>
    [HttpPost("sessions/end-others")]
    [ProducesResponseType<EndedSessionsResponse>(StatusCodes.Status200OK)]
    public async Task<EndedSessionsResponse> EndOtherSessionsAsync(CancellationToken cancellationToken) =>
        new(await _sessions.EndAllAsync(User.UserId(), User.SessionId(), User.UserId(), cancellationToken));

    private async Task<AccessUser?> CurrentUserAsync(CancellationToken cancellationToken) =>
        (await _directory.DetailAsync(User.UserId(), cancellationToken))?.User;

    // The server decodes every escape of a path but %2F, so a slash in a name stays escaped in the route value.
    private static string Unescaped(string thing) => thing.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase);

    private ObjectResult NotAThing() =>
        Problem(
            title: $"A pin names a thing as kind:environment:name, at most {ThingIds.MaxLength} characters.",
            statusCode: StatusCodes.Status400BadRequest);

    private ObjectResult WrongPassword() =>
        Problem(title: "The password is wrong.", statusCode: StatusCodes.Status400BadRequest);
}
