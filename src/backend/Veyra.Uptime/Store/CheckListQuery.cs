using Veyra.Core.Uptime;

namespace Veyra.Uptime.Store;

/// <summary>Which checks a list asks for. The store filters them, never the browser.</summary>
/// <param name="Environments">Only checks of these environments; <see langword="null"/> for every one.</param>
/// <param name="State">Only checks in this state; <see langword="null"/> for any.</param>
/// <param name="Search">Only checks whose name or target holds this text, in any case.</param>
/// <param name="Watches">Only checks that watch this service or host, its name in any case.</param>
internal sealed record CheckListQuery(
    IReadOnlyList<string>? Environments,
    UptimeState? State,
    string? Search,
    CheckWatches? Watches = null);
