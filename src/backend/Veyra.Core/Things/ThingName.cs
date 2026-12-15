using Veyra.Core.Alerts;

namespace Veyra.Core.Things;

/// <summary>A thing's display name (ADR 0072): a label people gave it, never a rename.</summary>
/// <param name="Kind">The kind of thing: a service, a host, a database server, or a container.</param>
/// <param name="Name">
/// Its name in telemetry; a database server's is its engine and server, a container's its host and its name,
/// <c>web-01/shop-api</c>.
/// </param>
/// <param name="DisplayName">What people call it.</param>
public sealed record ThingName(AlertBlockKind Kind, string Name, string DisplayName);
