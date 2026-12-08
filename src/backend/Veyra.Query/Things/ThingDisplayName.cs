using Veyra.Core.Alerts;

namespace Veyra.Query.Things;

/// <summary>The name people gave a thing (ADR 0072). The thing keeps its own name everywhere else.</summary>
/// <param name="Kind">The kind of thing: a service, a host, a database server, or a container.</param>
/// <param name="Name">Its name as its telemetry spells it; a database server's engine and server.</param>
/// <param name="DisplayName">The name people see first.</param>
/// <param name="ChangedBy">Who set it.</param>
/// <param name="ChangedAt">When.</param>
public sealed record ThingDisplayName(
    AlertBlockKind Kind,
    string Name,
    string DisplayName,
    string ChangedBy,
    DateTimeOffset ChangedAt);
