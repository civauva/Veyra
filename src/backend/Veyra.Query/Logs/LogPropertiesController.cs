using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Audit;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;

namespace Veyra.Query.Logs;

/// <summary>
/// Indexed properties (ADR 0063): the log attributes Veyra indexes because queries compare them, so those queries are
/// fast over any range. Everyone who may see Settings reads the choice and its reasons; Admins pin a property so it is
/// always indexed, or forbid one so it never is, and each change is recorded in the audit trail.
/// </summary>
[ApiController]
[Route("api/v1/log-properties")]
[Authorize(Policy = AreaPolicies.SettingsView)]
public sealed class LogPropertiesController : ControllerBase
{
    private readonly ILogIndexedProperties _properties;
    private readonly IAuditWriter _audit;
    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. MVC calls it for every request.</summary>
    /// <param name="properties">The indexed properties, kept by storage.</param>
    /// <param name="audit">Records who changed them.</param>
    /// <param name="clock">When a change was made.</param>
    public LogPropertiesController(ILogIndexedProperties properties, IAuditWriter audit, TimeProvider clock)
    {
        _properties = properties;
        _audit = audit;
        _clock = clock;
    }

    /// <summary>
    /// Reads the choice: the indexed properties with why and how much they are used, the properties asked for that
    /// wait, the forbidden ones, and the budget.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The choice.</returns>
    [HttpGet]
    public async Task<LogPropertyListResponse> ListAsync(CancellationToken cancellationToken)
    {
        var readout = await _properties.ReadAsync(cancellationToken);

        return new LogPropertyListResponse(
            readout.Indexed.Select(ToResponse).ToList(),
            readout.Candidates,
            readout.Forbidden,
            readout.Budget,
            readout.Most);
    }

    /// <summary>
    /// Pins a property, so it is always indexed. Its indexes are built in the background, newest day first, unless
    /// Veyra had chosen it already; its terms are indexed on a range once every day of it has its index.
    /// </summary>
    /// <param name="input">The property and how to index it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The property as listed.</returns>
    /// <response code="201">The property was pinned.</response>
    /// <response code="400">The name has a character an attribute key does not.</response>
    /// <response code="409">The property is pinned already, or 10 are.</response>
    [HttpPost]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType<LogPropertyResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> PinAsync(LogPropertyInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var name = input.Name.Trim();

        if (Invalid(name) is { } invalid)
        {
            return invalid;
        }

        var change = await _properties.PinAsync(name, input.Kind, By(), cancellationToken);

        if (change != LogPropertyChange.Added)
        {
            return Problem(
                title: change == LogPropertyChange.Exists
                    ? $"{name} is pinned already. To index it another way, unpin it first."
                    : string.Create(
                        CultureInfo.InvariantCulture,
                        $"{LogPropertyNames.Most} properties are pinned already, the most there may be. Unpin one."),
                statusCode: StatusCodes.Status409Conflict);
        }

        await RecordAsync(
            VeyraAudit.PropertyPinned,
            name,
            $"Pinned the log property {name} as {(input.Kind == LogPropertyKind.Number ? "a number" : "text")}.",
            cancellationToken);

        var pinned = (await _properties.ReadAsync(cancellationToken)).Indexed.Single(property => property.Name == name);

        return Created($"/api/v1/log-properties?name={Uri.EscapeDataString(name)}", ToResponse(pinned));
    }

    /// <summary>
    /// Unpins a property. Its indexes are dropped in the background, unless queries ask for it enough that Veyra
    /// chooses it again within the hour.
    /// </summary>
    /// <param name="name">The attribute's key.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The property is no longer pinned.</response>
    /// <response code="404">The property was not pinned.</response>
    [HttpDelete]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UnpinAsync([FromQuery] string name, CancellationToken cancellationToken)
    {
        if (!await _properties.UnpinAsync(name, cancellationToken))
        {
            return NotFound();
        }

        await RecordAsync(VeyraAudit.PropertyUnpinned, name, $"Unpinned the log property {name}.", cancellationToken);

        return NoContent();
    }

    /// <summary>
    /// Forbids indexing a property, such as one that holds personal data: Veyra never chooses it, and its indexes,
    /// pinned or not, are dropped in the background.
    /// </summary>
    /// <param name="input">The property.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="201">The property is forbidden.</response>
    /// <response code="400">The name has a character an attribute key does not.</response>
    /// <response code="409">The property was forbidden already.</response>
    [HttpPost("forbidden")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ForbidAsync(LogPropertyForbidInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var name = input.Name.Trim();

        if (Invalid(name) is { } invalid)
        {
            return invalid;
        }

        if (!await _properties.ForbidAsync(name, By(), cancellationToken))
        {
            return Problem(
                title: $"{name} is forbidden already.",
                statusCode: StatusCodes.Status409Conflict);
        }

        await RecordAsync(
            VeyraAudit.PropertyForbidden,
            name,
            $"Forbade indexing the log property {name}.",
            cancellationToken);

        return Created($"/api/v1/log-properties/forbidden?name={Uri.EscapeDataString(name)}", null);
    }

    /// <summary>Allows a forbidden property to be chosen again.</summary>
    /// <param name="name">The attribute's key.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The property may be indexed again.</response>
    /// <response code="404">The property was not forbidden.</response>
    [HttpDelete("forbidden")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AllowAsync([FromQuery] string name, CancellationToken cancellationToken)
    {
        if (!await _properties.AllowAsync(name, cancellationToken))
        {
            return NotFound();
        }

        await RecordAsync(
            VeyraAudit.PropertyAllowed,
            name,
            $"Allowed indexing the log property {name} again.",
            cancellationToken);

        return NoContent();
    }

    private ObjectResult? Invalid(string name) =>
        LogPropertyNames.IsValid(name)
            ? null
            : Problem(
                title: $"'{name}' cannot be indexed: use the attribute's key, "
                    + "with letters, digits, and . _ - / @ only.",
                statusCode: StatusCodes.Status400BadRequest);

    private Task RecordAsync(string action, string name, string message, CancellationToken cancellationToken) =>
        _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    action,
                    By(),
                    $"log property {name}",
                    "success",
                    message,
                    null,
                    null,
                    new Dictionary<string, string>(StringComparer.Ordinal) { ["veyra.logs.property"] = name },
                    new Dictionary<string, string>()),
            ],
            cancellationToken);

    private string By() =>
        User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";

    private static LogPropertyResponse ToResponse(LogIndexedProperty property) =>
        new(
            property.Name,
            property.Kind,
            property.Pinned,
            property.Reason,
            property.AddedAt,
            property.AddedBy,
            property.DaysIndexed,
            property.Days,
            property.Bytes,
            property.DaysUsed,
            property.Queries);
}
