namespace Veyra.Uptime.Checks;

/// <summary>What a check checks, as the API and the database spell it (ADR 0049).</summary>
internal static class CheckKinds
{
    /// <summary>An HTTP or HTTPS address that must answer with an expected status.</summary>
    public const string Http = "http";

    /// <summary>A host and port that must accept a connection.</summary>
    public const string Tcp = "tcp";

    /// <summary>A name that must resolve.</summary>
    public const string Dns = "dns";

    /// <summary>A host that must answer an ICMP echo.</summary>
    public const string Ping = "ping";

    /// <summary>A Windows service on a host with an agent, which must be running.</summary>
    public const string WindowsService = "windows-service";

    /// <summary>Every kind.</summary>
    public static IReadOnlyList<string> All { get; } = [Http, Tcp, Dns, Ping, WindowsService];

    /// <summary>
    /// Whether Veyra runs the kind itself, on an interval; a Windows service is told by its agent instead.
    /// </summary>
    /// <param name="kind">The kind.</param>
    /// <returns>Whether it does.</returns>
    public static bool RunsOnInterval(string kind) => kind != WindowsService;
}
