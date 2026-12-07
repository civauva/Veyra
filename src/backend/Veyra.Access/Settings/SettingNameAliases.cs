namespace Veyra.Access.Settings;

/// <summary>
/// The names that settings had in files exported before a rename, mapped to today's names, so an old file still
/// imports what it meant. The saved settings themselves are renamed by migrations; a file outlives them.
/// </summary>
internal static class SettingNameAliases
{
    /// <summary>The file format version that came with alert levels (ADR 0061).</summary>
    public const int AlertLevelsVersion = 2;

    private const string _alerting = "Veyra:Alerting:";

    private const string _catalog = _alerting + "Catalog:";

    // Rules whose old warning is now their critical level and whose old caution is now their warning (ADR 0061).
    private static readonly HashSet<string> _climbing = new(StringComparer.OrdinalIgnoreCase)
    {
        "ErrorRate",
        "Latency",
        "DiskSpace",
        "ContainerRestarts",
        "ContainerMemory",
        "DatabaseBlocking",
        "DatabaseBackupAge",
        "CertificateExpiry",
        "DatabaseConnections",
        "DatabaseWraparound",
    };

    // The rules whose levels moved otherwise; null drops a setting whose level is gone.
    private static readonly Dictionary<string, string?> _moved = new(StringComparer.OrdinalIgnoreCase)
    {
        [_alerting + "DiskFilling:CautionDays"] = _alerting + "DiskFilling:AdviceDays",
        [_alerting + "DatabaseLongQuery:CautionMinutes"] = _alerting + "DatabaseLongQuery:AdviceMinutes",
        [_alerting + "DatabaseDeadlocks:WarningDeadlocks"] = null,
        [_alerting + "DatabaseDeadlocks:CautionDeadlocks"] = _alerting + "DatabaseDeadlocks:WarningDeadlocks",
    };

    /// <summary>A file's values under today's names.</summary>
    /// <param name="formatVersion">The version of the file's format: which names it was written with.</param>
    /// <param name="values">The file's values by name.</param>
    /// <returns>The values by today's names; a value whose setting is gone is left out.</returns>
    public static IReadOnlyDictionary<string, string> Upgrade(
        int formatVersion,
        IReadOnlyDictionary<string, string> values)
    {
        ArgumentNullException.ThrowIfNull(values);

        if (formatVersion >= AlertLevelsVersion)
        {
            return values;
        }

        var upgraded = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        foreach (var (name, value) in values)
        {
            if (BeforeAlertLevels(name) is { } renamed)
            {
                upgraded[renamed] = value;
            }
        }

        return upgraded;
    }

    // A name as it was before alert levels, mapped as the Access migration V0019 maps the saved settings.
    private static string? BeforeAlertLevels(string name)
    {
        if (_moved.TryGetValue(name, out var moved))
        {
            return moved;
        }

        var parts = name.Split(':');
        var isCatalogLevel = parts.Length == 5 && name.StartsWith(_catalog, StringComparison.OrdinalIgnoreCase);
        var isRuleLevel = parts.Length == 4
            && name.StartsWith(_alerting, StringComparison.OrdinalIgnoreCase)
            && _climbing.Contains(parts[2]);

        if (!isCatalogLevel && !isRuleLevel)
        {
            return name;
        }

        var level = parts[^1];
        parts[^1] = level.StartsWith("Warning", StringComparison.OrdinalIgnoreCase)
            ? "Critical" + level["Warning".Length..]
            : level.StartsWith("Caution", StringComparison.OrdinalIgnoreCase)
                ? "Warning" + level["Caution".Length..]
                : level;

        return string.Join(':', parts);
    }
}
