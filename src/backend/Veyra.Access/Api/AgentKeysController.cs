using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Access.Agents;
using Veyra.Access.Sessions;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>Agent keys for AI agents that read Veyra over MCP (ADR 0084). Admins only.</summary>
[ApiController]
[Route("api/v1/agent-keys")]
[Authorize(Policy = VeyraPolicies.Admin)]
[AccessErrors]
public sealed class AgentKeysController : ControllerBase
{
    private readonly AgentKeyService _keys;

    private readonly TimeProvider _clock;

    internal AgentKeysController(AgentKeyService keys, TimeProvider clock)
    {
        _keys = keys;
        _clock = clock;
    }

    /// <summary>Every agent key, newest first, without secrets.</summary>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The keys.</returns>
    [HttpGet]
    public async Task<IEnumerable<AgentKeyResponse>> ListAsync(CancellationToken cancellationToken)
    {
        var now = _clock.GetUtcNow();

        return (await _keys.ListAsync(cancellationToken)).Select(key => AgentKeyResponse.Of(key, now));
    }

    /// <summary>Creates an agent key; its secret is in this answer only.</summary>
    /// <param name="request">The key asked for.</param>
    /// <param name="cancellationToken">Stops the work.</param>
    /// <returns><c>201</c> with the key and its secret, or <c>400</c> saying what to fix.</returns>
    [HttpPost]
    [Consumes("application/json")]
    [ProducesResponseType<AgentKeyCreatedResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> CreateAsync(AgentKeyRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var (key, secret) = await _keys.CreateAsync(
            new AgentKeyInput(
                request.Name ?? string.Empty,
                request.TeamId ?? Guid.Empty,
                request.ShowSqlText,
                request.ShowLogBodies,
                request.ShowRequestDetails,
                request.ShowSourceCode,
                request.ExpiresInDays ?? 30,
                request.AllowedNetworks ?? []),
            User.UserId(),
            Actor(),
            cancellationToken);

        return Created(
            $"/api/v1/agent-keys/{key.Id}",
            new AgentKeyCreatedResponse(AgentKeyResponse.Of(key, _clock.GetUtcNow()), secret));
    }

    /// <summary>Revokes an agent key; it stops at once.</summary>
    /// <param name="id">The key.</param>
    /// <param name="cancellationToken">Stops the work.</param>
    /// <returns><c>204</c>, or <c>404</c> when no key that holds has this ID.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RevokeAsync(Guid id, CancellationToken cancellationToken) =>
        await _keys.RevokeAsync(id, User.UserId(), Actor(), cancellationToken) ? NoContent() : NotFound();

    private string Actor() => User.FindFirstValue(ClaimTypes.Email) ?? User.UserId().ToString();
}
