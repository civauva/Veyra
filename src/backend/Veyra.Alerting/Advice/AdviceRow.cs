using Veyra.Core.Alerts;

namespace Veyra.Alerting.Advice;

/// <summary>One row of the Advice list as the read finds it, before it is worded for the person (ADR 0067).</summary>
/// <param name="Source">One of the <see cref="AdviceSources"/>.</param>
/// <param name="Id">Its ID, the source and a key unique within it.</param>
/// <param name="Rule">An alert's rule; null for findings.</param>
/// <param name="ThingKind">The kind of thing it belongs to; <c>job</c> for an alert of a job rule.</param>
/// <param name="BlockKind">The kind of block it names.</param>
/// <param name="Environment">The block's environment, or <see langword="null"/>.</param>
/// <param name="BlockName">The block's name.</param>
/// <param name="Part">The part: an alert's, a finding's database, or an N+1 finding's route.</param>
/// <param name="ThingPart">The part that names its thing: a container's host or a job's name; otherwise null.</param>
/// <param name="JobSource">For a job's alert, <c>trace</c> or <c>sqlagent</c>; otherwise null.</param>
/// <param name="Title">A stored finding's title; null for alerts and N+1 findings, which are worded when read.</param>
/// <param name="Why">A stored finding's why.</param>
/// <param name="Fix">A stored finding's fix.</param>
/// <param name="Script">A stored finding's script.</param>
/// <param name="Severity">Warning or Advice.</param>
/// <param name="Impact">A share from 0 to 1, or null.</param>
/// <param name="Since">When it was first found, or the alert opened.</param>
/// <param name="CameBackAt">When it was found again after it was gone, or null.</param>
/// <param name="Link">A stored finding's link; null for the others, whose links are built when read.</param>
/// <param name="Value">An alert's latest measurement, or an N+1 finding's latest calls in one request.</param>
/// <param name="Statement">An N+1 finding's statement.</param>
/// <param name="Method">An N+1 finding's HTTP method, or null.</param>
/// <param name="Route">An N+1 finding's route.</param>
internal sealed record AdviceRow(
    string Source,
    string Id,
    string? Rule,
    string ThingKind,
    AlertBlockKind BlockKind,
    string? Environment,
    string BlockName,
    string? Part,
    string? ThingPart,
    string? JobSource,
    string? Title,
    string? Why,
    string? Fix,
    string? Script,
    AlertSeverity Severity,
    double? Impact,
    DateTimeOffset Since,
    DateTimeOffset? CameBackAt,
    string? Link,
    double? Value,
    string? Statement,
    string? Method,
    string? Route);
