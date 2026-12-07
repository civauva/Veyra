using Veyra.Access.Settings;

namespace Veyra.Access.Tests.Settings;

/// <summary>Files exported before alert levels (ADR 0061) import what they meant.</summary>
public class SettingNameAliasesTests
{
    [Fact]
    public void Upgrade_FileBeforeAlertLevels_MapsEachRulesOldLevelsToTheNewNames()
    {
        var old = new Dictionary<string, string>
        {
            ["Veyra:Alerting:ErrorRate:CautionRatio"] = "0.02",
            ["Veyra:Alerting:ErrorRate:WarningRatio"] = "0.1",
            ["Veyra:Alerting:DiskFilling:CautionDays"] = "10",
            ["Veyra:Alerting:DiskFilling:WarningDays"] = "2",
            ["Veyra:Alerting:DatabaseLongQuery:CautionMinutes"] = "3",
            ["Veyra:Alerting:DatabaseLongQuery:WarningMinutes"] = "20",
            ["Veyra:Alerting:DatabaseDeadlocks:CautionDeadlocks"] = "2",
            ["Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks"] = "4",
            ["Veyra:Alerting:Catalog:LogBackupAge:Caution"] = "60",
            ["Veyra:Alerting:Catalog:LogBackupAge:Warning"] = "240",
            ["Veyra:Alerting:Catalog:LogBackupAge:Enabled"] = "false",
            ["Veyra:Query:MaxPageSize"] = "500",
        };

        var upgraded = SettingNameAliases.Upgrade(1, old);

        Assert.Equal(
            new Dictionary<string, string>
            {
                ["Veyra:Alerting:ErrorRate:WarningRatio"] = "0.02",
                ["Veyra:Alerting:ErrorRate:CriticalRatio"] = "0.1",
                ["Veyra:Alerting:DiskFilling:AdviceDays"] = "10",
                ["Veyra:Alerting:DiskFilling:WarningDays"] = "2",
                ["Veyra:Alerting:DatabaseLongQuery:AdviceMinutes"] = "3",
                ["Veyra:Alerting:DatabaseLongQuery:WarningMinutes"] = "20",
                ["Veyra:Alerting:DatabaseDeadlocks:WarningDeadlocks"] = "2",
                ["Veyra:Alerting:Catalog:LogBackupAge:Warning"] = "60",
                ["Veyra:Alerting:Catalog:LogBackupAge:Critical"] = "240",
                ["Veyra:Alerting:Catalog:LogBackupAge:Enabled"] = "false",
                ["Veyra:Query:MaxPageSize"] = "500",
            }.OrderBy(pair => pair.Key),
            upgraded.OrderBy(pair => pair.Key));
    }

    [Fact]
    public void Upgrade_FileWithAlertLevels_KeepsItsNames()
    {
        var current = new Dictionary<string, string> { ["Veyra:Alerting:ErrorRate:WarningRatio"] = "0.02" };

        var upgraded = SettingNameAliases.Upgrade(SettingNameAliases.AlertLevelsVersion, current);

        Assert.Same(current, upgraded);
    }
}
