using Veyra.Core.Alerts;

namespace Veyra.Core.Things;

/// <summary>
/// The areas of a thing's page per kind, in the kind's own order, and the area each alert rule lights (ADR 0058). Pure;
/// the Query module ranks a thing's strip with it, and the web app shows the areas in the order it is given.
/// </summary>
/// <remarks>
/// Core cannot see the Alerting module's rule catalog, so the rules are named here by their IDs. The database areas
/// follow the server screen's areas of the Alerting module, with its <c>databases</c> area split into backups and
/// storage; a test in the Alerting module keeps the two in step.
/// </remarks>
public static class ThingAreas
{
    /// <summary>The first area of every thing: what needs you now, or that nothing does.</summary>
    public const string Now = "now";

    /// <summary>The health of an area with an open critical alert.</summary>
    public const string Critical = "Critical";

    /// <summary>The health of an area with an open warning and no critical alert.</summary>
    public const string Warning = "Warning";

    /// <summary>
    /// The health of an area whose only open alerts are advice: a blue dot that points at a recommendation, never
    /// counted as unhealthy (ADR 0061).
    /// </summary>
    public const string Advice = "Advice";

    /// <summary>The health of an area without open alerts.</summary>
    public const string Ok = "Ok";

    /// <summary>
    /// The area that lists a thing's rows of the Advice list (ADR 0067). It is in a thing's strip only while the thing
    /// has some, with <see cref="Advice"/> as its health and their number as its count.
    /// </summary>
    public const string AdviceArea = "advice";

    // The area of a database server that a rule without an area of its own belongs to.
    private const string _server = "server";

    private static readonly string[] _service = [Now, "routes", "runtime", "dependencies", "logs", "checks"];

    private static readonly string[] _host = [Now, "resources", "programs", "containers", "dependencies", "checks"];

    private static readonly string[] _sqlServer =
        [Now, "live", "queries", "waits", "blocking", "backups", "storage", "jobs", "events", _server];

    // A job's runs and a check's outages and runs are its history; what needs the person is on Now, and a job's own
    // rules light its runs too.
    private static readonly string[] _job = [Now, "runs"];

    private static readonly string[] _check = [Now, "outages", "runs"];

    private static readonly string[] _nowOnly = [Now];

    // The rules of services and hosts that have an area of their own; any other rule is Now's.
    private static readonly Dictionary<string, string> _blockRules = new(StringComparer.Ordinal)
    {
        ["error-rate"] = "routes",
        ["latency-p95"] = "routes",
        ["n-plus-one"] = "routes",
        ["disk-space"] = "resources",
        ["disk-filling"] = "resources",
    };

    // The rules about a job's runs (ADR 0059): a traced job's, and a SQL Server Agent job's (ADR 0018, ADR 0020).
    private static readonly Dictionary<string, string> _jobRules = new(StringComparer.Ordinal)
    {
        ["job-failed"] = "runs",
        ["db-agent-job"] = "runs",
        ["db-job-overrun"] = "runs",
        ["db-job-late"] = "runs",
    };

    // The database rules that have an area of their own; any other rule of a database server is the server's.
    private static readonly Dictionary<string, string> _databaseRules = new(StringComparer.Ordinal)
    {
        ["db-tempdb-session"] = "live",

        ["db-plan-regression"] = "queries",
        ["db-long-query"] = "queries",

        ["db-blocking"] = "blocking",
        ["db-deadlocks"] = "blocking",
        ["db-head-blocker"] = "blocking",
        ["db-open-transaction"] = "blocking",

        ["db-backup-age"] = "backups",
        ["db-log-backup-age"] = "backups",
        ["db-log-chain"] = "backups",

        // A database's state, its integrity check, and its damaged pages are each database's, as Storage shows them.
        ["db-offline"] = "storage",
        ["db-checkdb-age"] = "storage",
        ["db-damaged-pages"] = "storage",
        ["db-volume-space"] = "storage",
        ["db-log-full"] = "storage",
        ["db-vlf-count"] = "storage",
        ["db-wraparound"] = "storage",

        ["db-agent-job"] = "jobs",
        ["db-agent-stopped"] = "jobs",
        ["db-job-overrun"] = "jobs",
        ["db-job-late"] = "jobs",

        ["db-severe-error"] = "events",
        ["db-read-retry"] = "events",
        ["db-slow-io"] = "events",
        ["db-memory-error"] = "events",
        ["db-login-failures"] = "events",
        ["db-memory-dump"] = "events",
    };

    /// <summary>The areas of a kind's page, in the kind's own order; <see cref="Now"/> is always first.</summary>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <param name="engine">
    /// For a database server, its engine, such as <c>microsoft.sql_server</c>. A PostgreSQL server has only Now until
    /// its areas are built; any other engine has SQL Server's areas.
    /// </param>
    /// <returns>The areas.</returns>
    /// <exception cref="ArgumentException">The kind is not one of the <see cref="ThingKinds"/>.</exception>
    public static IReadOnlyList<string> Of(string kind, string? engine = null) => kind switch
    {
        ThingKinds.Service => _service,
        ThingKinds.Host => _host,
        ThingKinds.Database => IsPostgres(engine) ? _nowOnly : _sqlServer,
        ThingKinds.Job => _job,
        ThingKinds.Check => _check,
        ThingKinds.Container => _nowOnly,
        _ => throw new ArgumentException($"'{kind}' is not a kind of thing.", nameof(kind)),
    };

    /// <summary>The area of a kind's page that a rule's alerts light.</summary>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <param name="engine">For a database server, its engine; see <see cref="Of"/>.</param>
    /// <param name="rule">The rule, such as <c>db-log-full</c>.</param>
    /// <returns>
    /// The rule's area when the kind's page has it; otherwise <see cref="Now"/>, so every alert lights some area.
    /// </returns>
    public static string AreaOf(string kind, string? engine, string rule)
    {
        ArgumentNullException.ThrowIfNull(rule);

        var area = kind switch
        {
            ThingKinds.Database => _databaseRules.GetValueOrDefault(rule, _server),
            ThingKinds.Job => _jobRules.GetValueOrDefault(rule, Now),
            _ => _blockRules.GetValueOrDefault(rule, Now),
        };

        return Of(kind, engine).Contains(area, StringComparer.Ordinal) ? area : Now;
    }

    /// <summary>
    /// Whether a rule's alerts are about a job (ADR 0059). A job's alerts name its service or database server with the
    /// job's name as the part; only these rules' alerts are the job's, so another rule's part that reads like the job's
    /// name, such as a route, is not.
    /// </summary>
    /// <param name="rule">The rule, such as <c>job-failed</c>.</param>
    /// <returns><see langword="true"/> for a job's rule.</returns>
    public static bool IsJobRule(string rule) => rule is not null && _jobRules.ContainsKey(rule);

    /// <summary>
    /// How each area of a thing's page is from its open alerts: Now first, with the thing's worst; then the rest worst
    /// first, where alike areas keep the kind's own order.
    /// </summary>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <param name="engine">For a database server, its engine; see <see cref="Of"/>.</param>
    /// <param name="open">The thing's open alerts.</param>
    /// <returns>Every area of the kind with its health and its number of alerts.</returns>
    public static IReadOnlyList<ThingAreaState> Rank(string kind, string? engine, IReadOnlyCollection<ThingAlert> open)
    {
        ArgumentNullException.ThrowIfNull(open);

        var areas = Of(kind, engine);
        var lit = open.Select(alert => (Area: AreaOf(kind, engine, alert.Rule), alert.Severity)).ToList();
        var now = new ThingAreaState(Now, HealthOf(lit.Select(alert => alert.Severity)), lit.Count);

        // OrderBy is stable, so alike areas keep the kind's order.
        var rest = areas
            .Skip(1)
            .Select(area =>
            {
                var own = lit.Where(alert => alert.Area == area).Select(alert => alert.Severity).ToList();

                return new ThingAreaState(area, HealthOf(own), own.Count);
            })
            .OrderBy(state => Order(state.Health));

        return [now, .. rest];
    }

    /// <summary>
    /// A ranked strip with the thing's Advice area (ADR 0067) in its place: after Now and every area worse than advice,
    /// before the areas that are ok. Without rows the strip stays as it is, so a thing with no advice has no such area.
    /// </summary>
    /// <param name="areas">The strip as <see cref="Rank"/> gives it, Now first.</param>
    /// <param name="advice">How many rows of the Advice list the thing has.</param>
    /// <returns>The strip.</returns>
    public static IReadOnlyList<ThingAreaState> WithAdvice(IReadOnlyList<ThingAreaState> areas, int advice)
    {
        ArgumentNullException.ThrowIfNull(areas);

        if (advice <= 0)
        {
            return areas;
        }

        var area = new ThingAreaState(AdviceArea, Advice, advice);
        var at = areas.Count;

        for (var index = 1; index < areas.Count; index++)
        {
            if (Order(areas[index].Health) > Order(Advice))
            {
                at = index;

                break;
            }
        }

        return [.. areas.Take(at), area, .. areas.Skip(at)];
    }

    /// <summary>The health of a thing from its open alerts: the worst of them that counts against health.</summary>
    /// <remarks>Advice never counts as unhealthy (ADR 0061): a thing with only advice open is ok.</remarks>
    /// <param name="severities">The alerts' levels.</param>
    /// <returns><see cref="Critical"/>, <see cref="Warning"/>, or <see cref="Ok"/>.</returns>
    public static string HealthOfThing(IEnumerable<AlertSeverity> severities)
    {
        ArgumentNullException.ThrowIfNull(severities);

        return HealthOf(severities.Where(severity => severity >= AlertSeverity.Warning));
    }

    /// <summary>The dot of an area from some open alerts: the worst of them, advice included.</summary>
    /// <param name="severities">The alerts' levels.</param>
    /// <returns>
    /// <see cref="Critical"/>, <see cref="Warning"/>, <see cref="Advice"/>, or <see cref="Ok"/> when there are none.
    /// </returns>
    public static string HealthOf(IEnumerable<AlertSeverity> severities)
    {
        ArgumentNullException.ThrowIfNull(severities);

        var worst = severities.DefaultIfEmpty().Max();

        return worst switch
        {
            AlertSeverity.Critical => Critical,
            AlertSeverity.Warning => Warning,
            AlertSeverity.Advice => Advice,
            _ => Ok,
        };
    }

    // Whether an engine is PostgreSQL's, as db.system.name spells it (postgresql) or as people write it.
    private static bool IsPostgres(string? engine) =>
        engine is not null && engine.StartsWith("postgres", StringComparison.OrdinalIgnoreCase);

    // Worst first.
    private static int Order(string health) => health switch
    {
        Critical => 0,
        Warning => 1,
        Advice => 2,
        _ => 3,
    };
}
