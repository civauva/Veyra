using System.Globalization;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Audit;
using Veyra.Core.Security;

namespace Veyra.Query.Audit;

/// <summary>
/// The audit trail (VEY-100, ADR 0041): its records, filtered on the server, one record whole, a CSV export, and the
/// check of its chain. Only Admins and the people an Admin named read it, and every read is itself recorded in it.
/// </summary>
[ApiController]
[Route("api/v1/audit")]
[Authorize(Policy = AreaPolicies.AuditTrailView)]
public sealed class AuditController : ControllerBase
{
    /// <summary>The window when none is given.</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromDays(7);

    /// <summary>The longest window: ten years, the longest retention.</summary>
    public static readonly TimeSpan MaxWindow = TimeSpan.FromDays(3650);

    /// <summary>The most records one export holds.</summary>
    public const int MaxExport = 100_000;

    private const int _exportPage = 1_000;

    private readonly IAuditTrail _trail;

    private readonly IAuditWriter _writer;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller.</summary>
    /// <param name="trail">Reads and checks the audit trail.</param>
    /// <param name="writer">Records each read in the trail.</param>
    /// <param name="clock">The time now, for the default window and the reads' records.</param>
    public AuditController(IAuditTrail trail, IAuditWriter writer, TimeProvider clock)
    {
        _trail = trail;
        _writer = writer;
        _clock = clock;
    }

    /// <summary>Lists the records of a window, newest first, with the latest check of the chain.</summary>
    /// <param name="from">The start of the window; 7 days before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="actor">Only this actor.</param>
    /// <param name="action">Only this action; ending in <c>*</c>, every action that starts so.</param>
    /// <param name="target">Only targets that contain this text.</param>
    /// <param name="service">Only this application.</param>
    /// <param name="before">The <c>next</c> of the previous page.</param>
    /// <param name="limit">The most records, from 1 to 500; 100 by default.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The page, or 400 when a parameter is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<AuditListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? actor,
        [FromQuery] string? action,
        [FromQuery] string? target,
        [FromQuery] string? service,
        [FromQuery] long? before,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (limit is < 1 or > 500)
        {
            return Problem(title: "The limit is from 1 to 500.", statusCode: 400);
        }

        if (Query(from, to, actor, action, target, service, before, (limit ?? 100) + 1) is not { } query)
        {
            return Problem(title: "The window is from before to, at most ten years.", statusCode: 400);
        }

        var records = await _trail.ListAsync(query, cancellationToken);
        var page = records.Take(query.Limit - 1).ToList();
        await RecordAsync(VeyraAudit.Read, Describe(query), $"Listed {page.Count} audit records.", cancellationToken);
        var check = await _trail.LatestCheckAsync(cancellationToken);

        return Ok(new AuditListResponse(
            page.Select(record => AuditRecordResponse.From(record, whole: false)).ToList(),
            records.Count > page.Count ? page[^1].Sequence : null,
            check is null ? null : AuditCheckResponse.From(check)));
    }

    /// <summary>Reads one record whole: every attribute and its hashes.</summary>
    /// <param name="sequence">The record's number in the chain.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The record, or 404.</returns>
    [HttpGet("{sequence:long}")]
    [ProducesResponseType<AuditRecordResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(long sequence, CancellationToken cancellationToken)
    {
        var record = await _trail.GetAsync(sequence, cancellationToken);

        if (record is null)
        {
            return NotFound();
        }

        await RecordAsync(
            VeyraAudit.Read,
            string.Create(CultureInfo.InvariantCulture, $"record {sequence}"),
            string.Create(CultureInfo.InvariantCulture, $"Opened audit record {sequence}."),
            cancellationToken);

        return Ok(AuditRecordResponse.From(record, whole: true));
    }

    /// <summary>
    /// Exports the records of a filter as CSV, newest first, at most <see cref="MaxExport"/>. A value that starts like
    /// a formula gets a leading <c>'</c>, so a spreadsheet shows it as text.
    /// </summary>
    /// <param name="from">The start of the window.</param>
    /// <param name="to">The end of the window.</param>
    /// <param name="actor">Only this actor.</param>
    /// <param name="action">Only this action, or with <c>*</c> every action that starts so.</param>
    /// <param name="target">Only targets that contain this text.</param>
    /// <param name="service">Only this application.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The CSV file, or 400 when the window is invalid.</returns>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpGet("export")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ExportAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? actor,
        [FromQuery] string? action,
        [FromQuery] string? target,
        [FromQuery] string? service,
        CancellationToken cancellationToken)
    {
        if (Query(from, to, actor, action, target, service, null, _exportPage) is not { } query)
        {
            return Problem(title: "The window is from before to, at most ten years.", statusCode: 400);
        }

        var csv = new StringBuilder(AuditCsv.Header);
        var count = 0;
        long? next = null;

        do
        {
            var page = await _trail.ListAsync(query with { Before = next }, cancellationToken);

            foreach (var record in page.Take(MaxExport - count))
            {
                csv.Append(AuditCsv.Row(record));
                count++;
            }

            next = page.Count == query.Limit ? page[^1].Sequence : null;
        }
        while (next is not null && count < MaxExport);

        if (next is not null)
        {
            csv.Append(string.Create(CultureInfo.InvariantCulture, $"# truncated at {MaxExport} records\r\n"));
        }

        await RecordAsync(
            VeyraAudit.Export,
            Describe(query),
            string.Create(CultureInfo.InvariantCulture, $"Exported {count} audit records."),
            cancellationToken);

        var name = string.Create(
            CultureInfo.InvariantCulture,
            $"veyra-audit-{_clock.GetUtcNow():yyyyMMdd-HHmmss}.csv");

        return File(Encoding.UTF8.GetBytes(csv.ToString()), "text/csv; charset=utf-8", name);
    }

    /// <summary>The latest check of the chain.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The check, or 204 before the first.</returns>
    [HttpGet("check")]
    [ProducesResponseType<AuditCheckResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> LatestCheckAsync(CancellationToken cancellationToken) =>
        await _trail.LatestCheckAsync(cancellationToken) is { } check
            ? Ok(AuditCheckResponse.From(check))
            : NoContent();

    /// <summary>Checks the whole chain now, as the nightly check does. Admins only.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The check.</returns>
    [Authorize(Policy = VeyraPolicies.Admin)]
    [HttpPost("check")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<AuditCheckResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> CheckAsync(CancellationToken cancellationToken)
    {
        var check = await _trail.CheckAsync(cancellationToken);
        await RecordAsync(
            VeyraAudit.Check,
            "audit trail",
            check.Intact
                ? string.Create(CultureInfo.InvariantCulture, $"Checked {check.Records} audit records: intact.")
                : string.Create(CultureInfo.InvariantCulture, $"Checked the audit trail: broken at {check.FirstBad}."),
            cancellationToken);

        return Ok(AuditCheckResponse.From(check));
    }

    private AuditQuery? Query(
        DateTimeOffset? from,
        DateTimeOffset? to,
        string? actor,
        string? action,
        string? target,
        string? service,
        long? before,
        int limit)
    {
        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - DefaultWindow;

        return start >= end || end - start > MaxWindow
            ? null
            : new AuditQuery(start, end, actor, action, target, service, before, limit);
    }

    // The filter of a read in a few words, for its own record: who read what.
    private static string Describe(AuditQuery query)
    {
        var parts = new List<string>
        {
            string.Create(CultureInfo.InvariantCulture, $"{query.From:O} to {query.To:O}"),
        };

        void Add(string name, string? value)
        {
            if (!string.IsNullOrWhiteSpace(value))
            {
                parts.Add($"{name} {value.Trim()}");
            }
        }

        Add("actor", query.Actor);
        Add("action", query.Action);
        Add("target", query.Target);
        Add("application", query.Service);

        return string.Join(", ", parts);
    }

    // Every read is recorded in the trail itself, in the same chain, so who read what is as checkable as the records.
    private Task RecordAsync(string action, string target, string text, CancellationToken cancellationToken)
    {
        var reader = User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";

        return _writer.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    action,
                    reader,
                    target,
                    "success",
                    text,
                    null,
                    null,
                    new Dictionary<string, string> { ["enduser.id"] = reader },
                    new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service }),
            ],
            cancellationToken);
    }
}
