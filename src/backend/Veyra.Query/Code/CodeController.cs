using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Query.Code;

/// <summary>
/// The code around a stack frame (ADR 0034), read by the server from the service's repository. Whoever sees the logs
/// sees the lines they point at, so Viewers may read it.
/// </summary>
[ApiController]
[Route("api/v1/code")]
[Authorize]
[CodeErrors]
public sealed class CodeController : ControllerBase
{
    private readonly CodeReader _reader;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Query module builds it, so its reader can stay internal.</summary>
    /// <param name="reader">Reads the code.</param>
    /// <param name="access">The person's access, whose services the code keeps to (ADR 0047).</param>
    internal CodeController(CodeReader reader, ICallerAccess access)
    {
        _reader = reader;
        _access = access;
    }

    /// <summary>Reads seven lines either side of a frame's line.</summary>
    /// <param name="service">The service that wrote the record.</param>
    /// <param name="file">The frame's file, as the trace names it.</param>
    /// <param name="line">The frame's line, from 1.</param>
    /// <param name="method">The frame's method, which gives a Java file its folders.</param>
    /// <param name="revision">
    /// The commit the record names in <c>vcs.ref.head.revision</c>; the code source's branch otherwise.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The lines.</returns>
    /// <response code="200">The lines were read.</response>
    /// <response code="400">The frame or the revision is not one Veyra reads.</response>
    /// <response code="404">
    /// No code source explains the service, the file or line is not there, or the person's teams do not see the
    /// service.
    /// </response>
    /// <response code="422">The file is larger than 1 MB.</response>
    /// <response code="502">The provider refused, failed, or did not answer in time.</response>
    [HttpGet]
    [ProducesResponseType<CodeResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> ReadAsync(
        [FromQuery, Required] string service,
        [FromQuery, Required] string file,
        [FromQuery, Range(1, int.MaxValue)] int line,
        [FromQuery] string? method,
        [FromQuery] string? revision,
        CancellationToken cancellationToken)
    {
        // A service the person does not see, in any environment they see, is not found (ADR 0047).
        // A stack frame is a request detail, so its code shows only to someone who sees request details (VEY-245).
        if (!_access.Current.ShowRequestDetails
            || !_access.Current.Scope.SeesBlockAnywhere(AlertBlockKind.Service, service))
        {
            return Problem(title: "Not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var read = await _reader.ReadAsync(
            new CodeQuery(service, file, line, method, string.IsNullOrWhiteSpace(revision) ? null : revision),
            cancellationToken);

        if (read.Lines is { } lines)
        {
            var source = read.Source!;

            return Ok(new CodeResponse(
                Service: source.Service,
                Provider: source.Provider,
                Repository: source.Repository,
                Path: lines.Path,
                Revision: lines.Revision,
                IsCommit: lines.IsCommit,
                Line: lines.Line,
                FirstLine: lines.FirstLine,
                Lines: lines.Lines));
        }

        var status = read.Outcome switch
        {
            CodeReadOutcome.NoSource or CodeReadOutcome.NotFound or CodeReadOutcome.OutOfRange =>
                StatusCodes.Status404NotFound,
            CodeReadOutcome.TooLarge => StatusCodes.Status422UnprocessableEntity,
            _ => StatusCodes.Status502BadGateway,
        };

        // The outcome lets the inspector say what to do, such as asking an Admin to add a code source.
        var problem = new ProblemDetails { Status = status, Title = read.Problem };
        problem.Extensions["outcome"] = read.Outcome.ToString();

        return new ObjectResult(problem) { StatusCode = status };
    }
}
