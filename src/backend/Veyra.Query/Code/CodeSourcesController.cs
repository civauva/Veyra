using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;

namespace Veyra.Query.Code;

/// <summary>
/// Code sources (ADR 0034): which repository explains a service's stack traces. Everyone signed in reads them, so the
/// inspector knows which frames can show their code; Admins add, change, and remove them. Tokens go in and never come
/// back.
/// </summary>
[ApiController]
[Route("api/v1/code-sources")]
[Authorize(Policy = AreaPolicies.SettingsView)]
[CodeErrors]
public sealed class CodeSourcesController : ControllerBase
{
    private readonly CodeSourceService _sources;

    /// <summary>Creates the controller. The Query module builds it, so its service can stay internal.</summary>
    /// <param name="sources">Adds, changes, and removes code sources.</param>
    internal CodeSourcesController(CodeSourceService sources)
    {
        _sources = sources;
    }

    /// <summary>Lists every code source, by service, without tokens.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The code sources.</returns>
    [HttpGet]
    public async Task<CodeSourceListResponse> ListAsync(CancellationToken cancellationToken) =>
        new((await _sources.ListAsync(cancellationToken)).Select(ToResponse).ToList());

    /// <summary>Adds a code source.</summary>
    /// <param name="input">The code source, with a read-only token if the repository is private.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The stored code source.</returns>
    /// <response code="201">The code source was added.</response>
    /// <response code="400">The input breaks a rule; the title says which.</response>
    /// <response code="409">Another code source explains the service.</response>
    [HttpPost]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType<CodeSourceResponse>(StatusCodes.Status201Created)]
    public async Task<IActionResult> CreateAsync(CodeSourceInput input, CancellationToken cancellationToken)
    {
        var source = await _sources.AddAsync(input, cancellationToken);

        return Created($"/api/v1/code-sources/{source.Id}", ToResponse(source));
    }

    /// <summary>
    /// Changes a code source. Leave the token out to keep the stored one; send it empty to remove it.
    /// </summary>
    /// <param name="id">The code source's ID.</param>
    /// <param name="input">The code source as it should be.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The stored code source.</returns>
    /// <response code="200">The code source was changed.</response>
    /// <response code="404">No code source has this ID.</response>
    [HttpPut("{id:guid}")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType<CodeSourceResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateAsync(Guid id, CodeSourceInput input, CancellationToken cancellationToken) =>
        await _sources.UpdateAsync(id, input, cancellationToken) is { } source ? Ok(ToResponse(source)) : NotFound();

    /// <summary>Removes a code source. Its service's frames no longer show their code.</summary>
    /// <param name="id">The code source's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The code source was removed.</response>
    /// <response code="404">No code source has this ID.</response>
    [HttpDelete("{id:guid}")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(Guid id, CancellationToken cancellationToken) =>
        await _sources.RemoveAsync(id, cancellationToken) ? NoContent() : NotFound();

    private static CodeSourceResponse ToResponse(CodeSource source) =>
        new(
            Id: source.Id,
            Service: source.Service,
            Provider: source.Provider,
            ServerUrl: source.ServerUrl,
            Repository: source.Repository,
            Branch: source.Branch,
            TracePrefix: source.TracePrefix,
            RepositoryFolder: source.RepositoryFolder,
            HasToken: source.TokenProtected is not null,
            CreatedAt: source.CreatedAt,
            UpdatedAt: source.UpdatedAt);
}
