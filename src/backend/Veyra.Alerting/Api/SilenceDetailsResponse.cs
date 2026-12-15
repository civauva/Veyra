namespace Veyra.Alerting.Api;

/// <summary>
/// Why a database server or host stopped reporting, for the page of its not-reporting alert (VEY-249): told now, from
/// the Veyra agent's own state, so the page says what the Settings screen says.
/// </summary>
/// <param name="LastFiguresAt">When its figures last arrived; <see langword="null"/> for never, or long ago.</param>
/// <param name="Cause">
/// Why, as far as Veyra can tell: <c>unreachable</c>, <c>refused</c>, <c>agent-stopped</c>, <c>not-set-up</c>, or
/// <c>no-figures</c> when nothing says why.
/// </param>
/// <param name="Detail">The error the agent logged, such as <c>connection refused</c>; otherwise none.</param>
/// <param name="Agent">The name of the agent that reads it or runs on the host; none when no agent does.</param>
/// <param name="AgentLastSeenAt">When that agent last connected to Veyra.</param>
/// <param name="Servers">
/// For a host whose agent stopped, the servers that agent reads, as blocks such as
/// <c>microsoft.sql_server sql01</c>: they are silent with it; otherwise empty.
/// </param>
public sealed record SilenceDetailsResponse(
    DateTimeOffset? LastFiguresAt,
    string Cause,
    string? Detail,
    string? Agent,
    DateTimeOffset? AgentLastSeenAt,
    IReadOnlyList<string> Servers);
