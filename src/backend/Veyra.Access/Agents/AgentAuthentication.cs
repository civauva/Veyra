using System.Globalization;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Agents;

/// <summary>
/// Signs in an AI agent by its agent key (ADR 0084). A key is accepted at <c>/mcp</c> over HTTPS, and on the reads the
/// MCP server makes of the REST API in-process, which carry the running process's secret; nowhere else.
/// </summary>
internal sealed class AgentAuthentication(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    /// <summary>The scheme's name.</summary>
    public const string SchemeName = AgentCalls.Scheme;

    private const string _bearer = "Bearer ";

    /// <summary>Whether a request presents an agent key, so the session scheme hands it to this one.</summary>
    /// <param name="context">The request.</param>
    /// <returns>True when its Authorization header holds a bearer agent key.</returns>
    public static bool Presents(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        var header = context.Request.Headers.Authorization.ToString();

        return header.StartsWith(_bearer + AgentCalls.KeyPrefix, StringComparison.Ordinal);
    }

    /// <summary>The agent key a request presents.</summary>
    /// <param name="context">The request.</param>
    /// <returns>The key, or null.</returns>
    public static string? KeyOf(HttpContext context) =>
        Presents(context) ? context.Request.Headers.Authorization.ToString()[_bearer.Length..].Trim() : null;

    /// <inheritdoc />
    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (KeyOf(Context) is not { } presented)
        {
            return AuthenticateResult.NoResult();
        }

        var services = Context.RequestServices;
        var atMcp = Request.Path.StartsWithSegments(AgentCalls.McpPath, StringComparison.OrdinalIgnoreCase);
        var inProcess = services.GetRequiredService<AgentCalls>().Matches(Request.Headers[AgentCalls.Header]);

        if (!atMcp && !inProcess)
        {
            return AuthenticateResult.Fail("An agent key is read only through /mcp.");
        }

        if (atMcp && !Request.IsHttps && !services.GetRequiredService<IHostEnvironment>().IsDevelopment())
        {
            return AuthenticateResult.Fail("An agent key is sent only over HTTPS.");
        }

        // The in-process reads come from Veyra itself; the agent's own address was checked when it called /mcp.
        var check = await services.GetRequiredService<AgentKeyService>().CheckAsync(
            presented,
            inProcess ? null : Context.Connection.RemoteIpAddress,
            !inProcess,
            Context.RequestAborted);

        if (check.Key is not { } key || check.Access is not { } access)
        {
            return AuthenticateResult.Fail(check.Refusal ?? "The agent key is refused.");
        }

        HttpCallerAccess.Set(Context, access);

        var identity = new ClaimsIdentity(
            [
                new Claim(ClaimTypes.NameIdentifier, key.Id.ToString()),
                new Claim(ClaimTypes.Name, key.Name),
                new Claim(VeyraPolicies.RoleClaimType, ((int)VeyraRole.Viewer).ToString(CultureInfo.InvariantCulture)),
                new Claim(AgentCalls.KeyClaim, key.Id.ToString()),
                .. key.ShowSourceCode ? [new Claim(AgentCalls.SourceCodeClaim, "true")] : Array.Empty<Claim>(),
            ],
            SchemeName);

        return AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), SchemeName));
    }

    /// <inheritdoc />
    protected override async Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        var failure = (await HandleAuthenticateOnceSafeAsync()).Failure?.Message;

        Response.StatusCode = StatusCodes.Status401Unauthorized;
        await Response.WriteAsJsonAsync(
            new { title = failure ?? "An agent key is needed.", status = StatusCodes.Status401Unauthorized },
            Context.RequestAborted);
    }
}
