using Veyra.Core.Alerts;

namespace Veyra.Alerting.Advice;

/// <summary>
/// A thing of the Advice list's <c>thing</c> filter, resolved to the rows that belong to it (ADR 0058, ADR 0067): a
/// service, host, database server, or container is its own block; a job is the alerts of its job rules on its service
/// or database server that name it; a check is its block by name.
/// </summary>
/// <param name="ThingKind">One of the <see cref="Core.Things.ThingKinds"/>.</param>
/// <param name="BlockKind">The kind of the block its rows name.</param>
/// <param name="BlockName">The block's name.</param>
/// <param name="Environment">
/// Its environment, which a row must have or name none; <see langword="null"/> for rows of any environment.
/// </param>
/// <param name="Part">The part its rows must name, such as a container's host or a job's name; null for any.</param>
/// <param name="JobSource">For a job, <c>trace</c> or <c>sqlagent</c>; null for other things.</param>
internal sealed record AdviceTarget(
    string ThingKind,
    AlertBlockKind BlockKind,
    string BlockName,
    string? Environment,
    string? Part,
    string? JobSource);
