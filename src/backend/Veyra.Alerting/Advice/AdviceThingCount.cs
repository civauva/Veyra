using Veyra.Core.Alerts;

namespace Veyra.Alerting.Advice;

/// <summary>How many rows of the Advice list one thing has, as the read groups them (ADR 0067).</summary>
/// <param name="ThingKind">The kind of thing.</param>
/// <param name="Environment">The thing's environment; empty for a host, database server, or container.</param>
/// <param name="BlockKind">The kind of block its rows name.</param>
/// <param name="BlockName">The block's name.</param>
/// <param name="ThingPart">A container's host or a job's name; otherwise null.</param>
/// <param name="JobSource">For a job, <c>trace</c> or <c>sqlagent</c>; otherwise null.</param>
/// <param name="Count">How many rows.</param>
internal sealed record AdviceThingCount(
    string ThingKind,
    string Environment,
    AlertBlockKind BlockKind,
    string BlockName,
    string? ThingPart,
    string? JobSource,
    int Count);
