using System.Globalization;
using Microsoft.Extensions.Options;
using Veyra.Core;
using Veyra.Core.Settings;

namespace Veyra.Uptime.Settings;

/// <summary>
/// The Uptime module's settings on the Settings screen: how long results and outages are kept, and how many checks
/// run at once (ADR 0017, ADR 0049).
/// </summary>
/// <param name="rules">The rules <see cref="UptimeOptions"/> must meet.</param>
internal sealed class UptimeSettings(IEnumerable<IValidateOptions<UptimeOptions>> rules)
    : ModuleSettings<UptimeOptions>(VeyraOptionNames.Uptime, rules)
{
    private static readonly UptimeOptions _defaults = new();

    /// <inheritdoc />
    public override IReadOnlyList<SettingDefinition> Definitions { get; } =
    [
        new(
            $"{VeyraOptionNames.Uptime}:{nameof(UptimeOptions.ResultDays)}",
            SettingSection.Data,
            "Uptime checks",
            "Keep check results for",
            "Each run of an uptime check, with its response time. A check's page draws its response time and lists "
            + "its recent runs from them.",
            SettingKind.WholeNumber,
            _defaults.ResultDays.ToString(CultureInfo.InvariantCulture))
        {
            Unit = "days",
            Minimum = 1,
            Maximum = 90,
        },
        new(
            $"{VeyraOptionNames.Uptime}:{nameof(UptimeOptions.OutageDays)}",
            SettingSection.Data,
            "Uptime checks",
            "Keep outages for",
            "The times a check was down. Uptime over a range is read from them, so it reaches back this far.",
            SettingKind.WholeNumber,
            _defaults.OutageDays.ToString(CultureInfo.InvariantCulture))
        {
            Unit = "days",
            Minimum = 7,
            Maximum = 365,
        },
        new(
            $"{VeyraOptionNames.Uptime}:{nameof(UptimeOptions.MaxParallel)}",
            SettingSection.Advanced,
            "Uptime checks",
            "Checks at once at most",
            "How many uptime checks run at the same moment. A check that is due waits for a free slot, so many slow "
            + "targets can delay the others.",
            SettingKind.WholeNumber,
            _defaults.MaxParallel.ToString(CultureInfo.InvariantCulture))
        {
            Unit = "checks",
            Minimum = 1,
            Maximum = 64,
            Advanced = true,
        },
    ];
}
