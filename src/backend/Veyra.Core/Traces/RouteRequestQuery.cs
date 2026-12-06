using Veyra.Core.Security;

namespace Veyra.Core.Traces;

/// <summary>
/// Which requests of one service to read (ADR 0058): its server spans in a window, whether or not a trace starts with
/// them, narrowed to a route and a method, as a route's page draws them.
/// </summary>
/// <param name="From">The start of the window, inclusive, on the request's start.</param>
/// <param name="To">The end of the window, exclusive.</param>
/// <param name="Service">The service that received the requests.</param>
/// <param name="Route">Only requests with this <c>http.route</c>; every route when <see langword="null"/>.</param>
/// <param name="Method">
/// Only requests with this <c>http.request.method</c>, or the older <c>http.method</c>; every method when
/// <see langword="null"/>.
/// </param>
/// <param name="Environments">Only requests of these environments; every one when <see langword="null"/>.</param>
/// <param name="Blocks">
/// Only requests of a block the person sees, by the service or the host (ADR 0047); every block when
/// <see langword="null"/>.
/// </param>
/// <param name="FailedOnly">Only requests whose span has error status.</param>
/// <param name="MinDuration">Only requests that took at least this long.</param>
/// <param name="MaxDuration">Only requests that took at most this long.</param>
public sealed record RouteRequestQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    string Service,
    string? Route = null,
    string? Method = null,
    IReadOnlyList<string>? Environments = null,
    VisibleBlocks? Blocks = null,
    bool FailedOnly = false,
    TimeSpan? MinDuration = null,
    TimeSpan? MaxDuration = null);
