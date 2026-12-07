using Veyra.Query.Blocking.Api;

namespace Veyra.Query.Logs.Lines.Api;

/// <summary>
/// The deadlock behind a deadlock victim's log line, on the SQL Server that recorded it (ADR 0062).
/// </summary>
/// <param name="Engine">The server's engine, as its route names it.</param>
/// <param name="Server">The server's name.</param>
/// <param name="Deadlock">The deadlock: its processes, the victim among them, and the resources they wanted.</param>
public sealed record LineDeadlockResponse(string Engine, string Server, DeadlockResponse Deadlock);
