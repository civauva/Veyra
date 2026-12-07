namespace Veyra.Storage.Logs;

/// <summary>An hour of one grouping's values: the scope in which <see cref="LogGroupValues"/> caps them.</summary>
/// <param name="Hour">The hour.</param>
/// <param name="Environment">The environment, if the sender set one.</param>
/// <param name="ServiceName">The service.</param>
/// <param name="Dimension">1 for the host, 3 for a property.</param>
/// <param name="Name">The property's name; empty for the host.</param>
internal sealed record LogGroupKey(
    DateTimeOffset Hour,
    string? Environment,
    string ServiceName,
    short Dimension,
    string Name);
