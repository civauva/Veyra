using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;
using Veyra.Core.Things;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Advice;

/// <summary>
/// The things of the Advice list (ADR 0058, ADR 0067): which thing a row belongs to, named as pins and pages name it,
/// and which rows belong to a thing a request names. A row belongs to its thing as an alert does on the thing's strip.
/// Pure; tested without a database.
/// </summary>
internal static class AdviceThings
{
    /// <summary>What a job's alerts name as their job source when the job is traced (ADR 0059).</summary>
    public const string TracedJob = "trace";

    /// <summary>What a job's alerts name as their job source when the job is a SQL Server Agent job.</summary>
    public const string AgentJob = "sqlagent";

    /// <summary>
    /// The rules whose alerts are about a job, with the job's name as their part (ADR 0059), the same as
    /// <see cref="ThingAreas.IsJobRule"/>; a test keeps the two equal.
    /// </summary>
    public static readonly IReadOnlyList<string> JobRules =
        [AlertRules.JobFailed, AlertRules.DatabaseAgentJob, "db-job-overrun", "db-job-late"];

    /// <summary>The thing a row or a group of rows belongs to, and the name a person knows it by.</summary>
    /// <param name="thingKind">The kind of thing.</param>
    /// <param name="environment">The environment of its rows, or <see langword="null"/>.</param>
    /// <param name="blockKind">The kind of block they name.</param>
    /// <param name="blockName">The block's name.</param>
    /// <param name="thingPart">A container's host or a job's name; otherwise null.</param>
    /// <param name="jobSource">For a job, <see cref="TracedJob"/> or <see cref="AgentJob"/>.</param>
    /// <param name="checks">The uptime checks, which name a check by its ID.</param>
    /// <returns>
    /// The thing's ID, and its name: a block's name, a container as <c>host/name</c>, a job's or check's own name. A
    /// check that no longer exists keeps its name where its ID would be.
    /// </returns>
    public static (ThingId Id, string Name) Of(
        string thingKind,
        string? environment,
        AlertBlockKind blockKind,
        string blockName,
        string? thingPart,
        string? jobSource,
        IReadOnlyList<CheckHealth> checks)
    {
        ArgumentNullException.ThrowIfNull(thingKind);
        ArgumentNullException.ThrowIfNull(blockName);
        ArgumentNullException.ThrowIfNull(checks);

        switch (thingKind)
        {
            case ThingKinds.Host or ThingKinds.Database:
                return (new ThingId(thingKind, "", blockName), blockName);

            case ThingKinds.Container:
                var container = thingPart is { Length: > 0 } host ? $"{host}/{blockName}" : blockName;

                return (new ThingId(thingKind, "", container), container);

            case ThingKinds.Job:
                var job = new JobKey(
                    jobSource == TracedJob ? JobSource.Trace : JobSource.SqlAgent,
                    environment,
                    new TelemetryBlock(blockKind, blockName),
                    thingPart ?? "");

                return (new ThingId(thingKind, environment ?? "", JobIds.Encode(job)), job.Name);

            case ThingKinds.Check:
                // A check's name is unique within its environment, and its page is addressed by its ID.
                var check = checks.FirstOrDefault(one =>
                    string.Equals(one.Name, blockName, StringComparison.Ordinal)
                    && (environment is null || one.Environment == environment));

                return check is null
                    ? (new ThingId(thingKind, environment ?? "", blockName), blockName)
                    : (new ThingId(thingKind, check.Environment, check.Id.ToString()), check.Name);

            default:
                return (new ThingId(ThingKinds.Service, environment ?? "", blockName), blockName);
        }
    }

    /// <summary>The rows a thing has: its block, and for a job its alerts, for a container its host.</summary>
    /// <param name="thing">The thing, as its page names it.</param>
    /// <param name="checks">The uptime checks, to find a check by its ID.</param>
    /// <returns>The target, or <see langword="null"/> when no such job or check exists, so no row is its.</returns>
    public static AdviceTarget? Resolve(ThingId thing, IReadOnlyList<CheckHealth> checks)
    {
        ArgumentNullException.ThrowIfNull(thing);
        ArgumentNullException.ThrowIfNull(checks);

        switch (thing.Kind)
        {
            case ThingKinds.Service:
                return new AdviceTarget(
                    ThingKinds.Service,
                    AlertBlockKind.Service,
                    thing.Name,
                    thing.EnvironmentOrNull,
                    null,
                    null);

            case ThingKinds.Host:
                return new AdviceTarget(ThingKinds.Host, AlertBlockKind.Host, thing.Name, null, null, null);

            case ThingKinds.Database:
                return new AdviceTarget(ThingKinds.Database, AlertBlockKind.Database, thing.Name, null, null, null);

            case ThingKinds.Container:
                // Neither Docker's names nor host names hold a slash, so the first one parts the host from the name.
                return thing.Name.IndexOf('/', StringComparison.Ordinal) is > 0 and var slash
                    ? new AdviceTarget(
                        ThingKinds.Container,
                        AlertBlockKind.Container,
                        thing.Name[(slash + 1)..],
                        null,
                        thing.Name[..slash],
                        null)
                    : new AdviceTarget(ThingKinds.Container, AlertBlockKind.Container, thing.Name, null, null, null);

            case ThingKinds.Job:
                if (!JobIds.TryDecode(thing.Name, out var job)
                    || (thing.Environment.Length > 0 && thing.Environment != (job.Environment ?? "")))
                {
                    return null;
                }

                return new AdviceTarget(
                    ThingKinds.Job,
                    job.Block.Kind,
                    job.Block.Name,
                    job.Environment,
                    job.Name,
                    job.Source == JobSource.Trace ? TracedJob : AgentJob);

            case ThingKinds.Check:
                if (!Guid.TryParse(thing.Name, out var id)
                    || checks.FirstOrDefault(one => one.Id == id) is not { } check
                    || (thing.Environment.Length > 0 && thing.Environment != check.Environment))
                {
                    return null;
                }

                return new AdviceTarget(
                    ThingKinds.Check,
                    AlertBlockKind.Check,
                    check.Name,
                    check.Environment,
                    null,
                    null);

            default:
                return null;
        }
    }
}
