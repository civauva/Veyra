using System.Text.RegularExpressions;

namespace Veyra.Core.Security;

/// <summary>
/// The REST routes an AI agent's MCP tools read (ADR 0084), and nothing else. An agent key is refused on every other
/// route and every method but GET, ahead of the controllers, so a new route is never reachable by agents until a tool
/// names it here.
/// </summary>
public static partial class AgentRoutes
{
    /// <summary>The code around a stack frame, which only keys allowed source code read (ADR 0034).</summary>
    public const string Code = "/api/v1/code";

    private static readonly Regex[] _allowed =
    [
        Route("/api/v1/overview/headline"),
        Route("/api/v1/things"),
        Route("/api/v1/search"),
        Route("/api/v1/alerts"),
        Route("/api/v1/alerts/summary"),
        Route("/api/v1/alerts/[0-9a-fA-F-]{36}"),
        Route("/api/v1/alerts/[0-9a-fA-F-]{36}/context"),
        Route("/api/v1/incidents"),
        Route("/api/v1/incidents/[0-9a-fA-F-]{36}"),
        Route("/api/v1/incidents/[0-9a-fA-F-]{36}/context"),
        Route("/api/v1/issues"),
        Route("/api/v1/issues/[0-9]+"),
        Route("/api/v1/logs"),
        Route("/api/v1/traces"),
        Route("/api/v1/traces/[0-9a-fA-F]{32}"),
        Route("/api/v1/traces/routes"),
        Route("/api/v1/metrics/services/[^/]+"),
        Route("/api/v1/metrics/services/[^/]+/routes"),
        Route("/api/v1/metrics/hosts/[^/]+"),
        Route("/api/v1/metrics/names"),
        Route("/api/v1/metrics/chart"),
        Route("/api/v1/metrics/databases/[^/]+/[^/]+/overview"),
        Route(
            "/api/v1/metrics/databases/[^/]+/[^/]+/"
            + "(queries|tuning|waits|blocking|backups|storage|jobs|events|server|availability|configuration|live)"),
        Route("/api/v1/metrics/databases/[^/]+/[^/]+/queries/[^/]+"),
        Route("/api/v1/metrics/databases/[^/]+/[^/]+/plans/[^/]+"),
        Route("/api/v1/advice"),
        Route("/api/v1/findings/n-plus-one"),
        Route("/api/v1/topology"),
        Route("/api/v1/jobs"),
        Route("/api/v1/jobs/[^/]+"),
        Route("/api/v1/uptime/checks"),
        Route("/api/v1/uptime/checks/[0-9a-fA-F-]{36}"),
        Route(Code),
    ];

    /// <summary>Whether an agent may read a path.</summary>
    /// <param name="path">The request's path, without its query.</param>
    /// <returns>True only for the tools' routes.</returns>
    public static bool Allows(string path) => _allowed.Any(route => route.IsMatch(path));

    private static Regex Route(string pattern) =>
        new($"^{pattern}/?$", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase, TimeSpan.FromMilliseconds(50));
}
