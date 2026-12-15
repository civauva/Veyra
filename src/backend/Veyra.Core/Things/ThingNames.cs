using Veyra.Core.Alerts;

namespace Veyra.Core.Things;

/// <summary>
/// The display names of things as read at one moment (ADR 0072), for the modules that write words about things, such
/// as Alerting's notifications, without reading Query's table. Names match without regard to case, as the map and the
/// browser match them.
/// </summary>
public sealed class ThingNames
{
    private readonly Dictionary<(AlertBlockKind Kind, string Name), string> _names;

    /// <summary>Holds the given names.</summary>
    /// <param name="names">The display names; a later one of the same thing wins.</param>
    public ThingNames(IEnumerable<ThingName> names)
    {
        ArgumentNullException.ThrowIfNull(names);

        _names = new Dictionary<(AlertBlockKind, string), string>(KeyComparer.Instance);

        foreach (var name in names)
        {
            _names[(name.Kind, name.Name)] = name.DisplayName;
        }
    }

    /// <summary>No display names: every thing is called by its name in telemetry.</summary>
    public static ThingNames None { get; } = new([]);

    /// <summary>Whether no thing has a display name.</summary>
    public bool IsEmpty => _names.Count == 0;

    /// <summary>A thing's display name.</summary>
    /// <param name="kind">The kind of thing.</param>
    /// <param name="name">Its name in telemetry.</param>
    /// <returns>The display name, or <see langword="null"/> when it has none.</returns>
    public string? Of(AlertBlockKind kind, string name) =>
        _names.TryGetValue((kind, name), out var displayName) ? displayName : null;

    // Kinds compared as they are, names without regard to case.
    private sealed class KeyComparer : IEqualityComparer<(AlertBlockKind Kind, string Name)>
    {
        public static readonly KeyComparer Instance = new();

        public bool Equals((AlertBlockKind Kind, string Name) x, (AlertBlockKind Kind, string Name) y) =>
            x.Kind == y.Kind && StringComparer.OrdinalIgnoreCase.Equals(x.Name, y.Name);

        public int GetHashCode((AlertBlockKind Kind, string Name) key) =>
            HashCode.Combine(key.Kind, StringComparer.OrdinalIgnoreCase.GetHashCode(key.Name));
    }
}
