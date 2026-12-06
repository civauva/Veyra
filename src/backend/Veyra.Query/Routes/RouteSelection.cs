namespace Veyra.Query.Routes;

/// <summary>Which requests of a service a route read is about.</summary>
/// <param name="Service">The service, from <c>service.name</c>.</param>
/// <param name="Environment">Only this environment; null for the service in every one it sends from.</param>
/// <param name="Route">Only this route template, such as <c>/orders/{id}</c>; null for every route.</param>
/// <param name="Method">Only this HTTP method; null for every method.</param>
internal sealed record RouteSelection(string Service, string? Environment, string? Route, string? Method);
