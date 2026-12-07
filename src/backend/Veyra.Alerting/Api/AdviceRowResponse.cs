namespace Veyra.Alerting.Api;

/// <summary>
/// One row of the Advice list (ADR 0067): what could be better, on which thing, why, how, and since when.
/// </summary>
/// <param name="Id">The row's ID: its source and a key unique within it, such as <c>Tuning:3f2a…</c>.</param>
/// <param name="Source"><c>Alert</c>, <c>NPlusOne</c>, <c>SqlServer</c>, or <c>Tuning</c>.</param>
/// <param name="Thing">The thing's ID, <c>kind:environment:name</c>, as pins and pages name it (ADR 0058).</param>
/// <param name="Kind">
/// The thing's kind: <c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, <c>check</c>, or <c>job</c>.
/// </param>
/// <param name="Environment">The thing's environment; empty for a host, database server, or container.</param>
/// <param name="Name">
/// The thing's name as a person knows it: a block's, a container's <c>host/name</c>, a job's or check's.
/// </param>
/// <param name="Part">
/// The database, the alert's part, or the route (<c>GET /orders/{id}</c>); null for the whole thing.
/// </param>
/// <param name="Title">One line.</param>
/// <param name="Why">Why it matters.</param>
/// <param name="Fix">What to do, in words.</param>
/// <param name="Script">A statement for a person to review and run, or null.</param>
/// <param name="Severity"><c>Warning</c> or <c>Advice</c>.</param>
/// <param name="Impact">A share from 0 to 1 of what fixing it can save, or null.</param>
/// <param name="Since">When it was first found, or the alert opened.</param>
/// <param name="CameBackAt">When it was found again after it was gone, or null.</param>
/// <param name="Link">The app path that opens its source, without a time range.</param>
public sealed record AdviceRowResponse(
    string Id,
    string Source,
    string Thing,
    string Kind,
    string Environment,
    string Name,
    string? Part,
    string Title,
    string Why,
    string Fix,
    string? Script,
    string Severity,
    double? Impact,
    DateTimeOffset Since,
    DateTimeOffset? CameBackAt,
    string Link);
