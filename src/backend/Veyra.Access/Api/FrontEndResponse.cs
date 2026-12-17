using Veyra.Core.Telemetry;

namespace Veyra.Access.Api;

/// <summary>
/// A front end on the Front ends page in Inventory (ADR 0087): what everyone who sees it may read. Its limits and key
/// stay on the Admins' read of browser apps.
/// </summary>
/// <param name="Id">The front end's id.</param>
/// <param name="Name">What people call it.</param>
/// <param name="Service">The service its telemetry is written as, whose page is its page.</param>
/// <param name="Environment">The environment it is written as.</param>
/// <param name="Origins">The websites it runs on.</param>
/// <param name="AllowLocalDevelopment">Whether it also runs on a developer's machine, on any port of localhost.</param>
/// <param name="LastHour">What it sent over the last hour, taken and refused.</param>
/// <param name="Seen">When and from which site its records were last taken and last refused.</param>
public sealed record FrontEndResponse(
    Guid Id,
    string Name,
    string Service,
    string Environment,
    IReadOnlyList<string> Origins,
    bool AllowLocalDevelopment,
    BrowserTrafficCounts LastHour,
    BrowserTrafficSeen Seen);
