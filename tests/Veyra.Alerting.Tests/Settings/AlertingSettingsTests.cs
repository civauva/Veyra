using Microsoft.Extensions.Configuration;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Settings;
using Veyra.Core.Settings;

namespace Veyra.Alerting.Tests.Settings;

public sealed class AlertingSettingsTests
{
    [Theory]
    [InlineData("Veyra:Alerting:ErrorRate:WarningRatio", "0.2", "Veyra:Alerting:ErrorRate:CriticalRatio")]
    [InlineData("Veyra:Alerting:Latency:WarningSeconds", "5", "Veyra:Alerting:Latency:CriticalSeconds")]
    [InlineData("Veyra:Alerting:DiskFilling:CriticalDays", "20", "Veyra:Alerting:DiskFilling:CriticalDays")]
    [InlineData("Veyra:Alerting:DiskSpace:ClearMargin", "0.95", "Veyra:Alerting:DiskSpace:ClearMargin")]
    [InlineData("Veyra:Alerting:Notifications:Smtp:Host", "smtp.example.com", "Veyra:Alerting:Notifications:Smtp:From")]
    public void Validate_BrokenRule_NamesTheFieldToFix(string key, string value, string field)
    {
        var problems = Settings().Validate(Configuration((key, value)));

        Assert.Contains(field, problems.Select(problem => problem.Key));
    }

    [Fact]
    public void Validate_Defaults_HaveNoProblems()
    {
        Assert.Empty(Settings().Validate(Configuration()));
    }

    [Theory]
    [InlineData("db-log-backup-age", "Log backup age")]
    [InlineData("error-rate", "Error rate")]
    [InlineData("disk-space", "Disk space")]
    public void Definitions_RuleSettings_CarryTheirRule(string rule, string group)
    {
        // A link from an alert opens just its rule's settings, so each of them says which rule it is (VEY-235).
        var own = Settings().Definitions.Where(definition => definition.Rule == rule).ToList();

        Assert.Contains(own, definition => definition.Group == group && definition.Label == "On");
        Assert.All(own, definition => Assert.Equal(SettingSection.Rules, definition.Section));
        Assert.Contains(own, definition => definition.Group == "Runbooks");
    }

    [Fact]
    public void Definitions_NotOfARule_CarryNone()
    {
        var smtp = Settings().Definitions.Single(definition => definition.Key.EndsWith(":Smtp:Host", StringComparison.Ordinal));

        Assert.Null(smtp.Rule);
    }

    [Fact]
    public void Definitions_SmtpPassword_IsASecret()
    {
        var password = Settings().Definitions.Single(
            definition => definition.Key.EndsWith(":Smtp:Password", StringComparison.Ordinal));

        Assert.Equal(SettingKind.Secret, password.Kind);
        Assert.Equal("VEYRA_SMTP_PASSWORD", password.EnvironmentVariable);
    }

    [Fact]
    public async Task ReviewAsync_ShorterAlertHistory_IsRisky()
    {
        var note = Assert.Single(await Settings().ReviewAsync(
            [new SettingChange("Veyra:Alerting:HistoryDays", "90", "30")],
            default));

        Assert.True(note.Risky);
        Assert.Contains("older than 30 days", note.Text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReviewAsync_RuleSwitchedOff_SaysItOpensNoAlerts()
    {
        var note = Assert.Single(await Settings().ReviewAsync(
            [new SettingChange("Veyra:Alerting:Latency:Enabled", null, "false")],
            default));

        Assert.False(note.Risky);
        Assert.Contains("opens no new alerts", note.Text, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Veyra:Alerting:Runbooks:error-rate", "ftp://wiki.example.com/error-rate")]
    [InlineData("Veyra:Alerting:Runbooks:db-head-blocker", "wiki/head-blocker")]
    [InlineData("Veyra:Alerting:Runbooks:planet", "https://wiki.example.com/planet")]
    [InlineData("Veyra:Alerting:Incidents:GroupingMinutes", "0")]
    [InlineData("Veyra:Alerting:Incidents:QuietMinutes", "61")]
    [InlineData("Veyra:Alerting:Incidents:QuietMinutes", "-1")]
    public void Validate_BrokenIncidentSetting_NamesItsKey(string key, string value)
    {
        var problems = Settings().Validate(Configuration((key, value)));

        Assert.Contains(key, problems.Select(problem => problem.Key));
    }

    [Fact]
    public void Validate_RunbookLinksOverHttpOrHttps_HaveNoProblems()
    {
        var problems = Settings().Validate(Configuration(
            ("Veyra:Alerting:Runbooks:error-rate", "https://wiki.example.com/runbooks/error-rate"),
            ("Veyra:Alerting:Runbooks:db-head-blocker", "http://wiki.local/head-blocker"),
            ("Veyra:Alerting:Runbooks:disk-space", "")));

        Assert.Empty(problems);
    }

    [Fact]
    public void Definitions_Runbooks_OneOptionalLinkPerRuleUnderAlertRules()
    {
        var runbooks = Settings().Definitions.Where(definition => definition.Group == "Runbooks").ToList();

        Assert.Equal(
            AlertRules.All.Select(rule => $"Veyra:Alerting:Runbooks:{rule}"),
            runbooks.Select(definition => definition.Key));
        Assert.All(runbooks, definition =>
        {
            Assert.Equal((SettingSection.Rules, SettingKind.Text, true), (definition.Section, definition.Kind, definition.Optional));
            Assert.Null(definition.Default);
        });
    }

    [Fact]
    public void Definitions_JobRule_IsASwitchOnByDefault()
    {
        var job = Settings().Definitions.Single(definition => definition.Key == "Veyra:Alerting:JobFailed:Enabled");

        Assert.Equal(
            (SettingSection.Rules, SettingKind.Switch, "true", false),
            (job.Section, job.Kind, job.Default, job.Advanced));
    }

    [Fact]
    public void Definitions_JobRuleFailuresInARow_IsAWholeNumberBesideTheSwitch()
    {
        var definitions = Settings().Definitions;
        var failures = definitions.Single(definition => definition.Key == "Veyra:Alerting:JobFailed:FailuresInARow");
        var position = definitions.ToList().IndexOf(failures);

        Assert.Equal(
            (SettingSection.Rules, SettingKind.WholeNumber, "1", "Failed jobs", 1d),
            (failures.Section, failures.Kind, failures.Default, failures.Group, failures.Minimum));
        Assert.Equal("Veyra:Alerting:JobFailed:Enabled", definitions[position - 1].Key);
    }

    [Fact]
    public void Definitions_JobRuleRunbook_IsNamedForPeople()
    {
        var runbook = Settings().Definitions.Single(definition => definition.Key == "Veyra:Alerting:Runbooks:job-failed");

        Assert.Equal("Failed jobs", runbook.Label);
    }

    [Fact]
    public void Definitions_GroupingWindow_IsFifteenMinutesUnderIncidents()
    {
        var grouping = Settings().Definitions.Single(definition => definition.Key == "Veyra:Alerting:Incidents:GroupingMinutes");

        Assert.Equal(("Incidents", SettingSection.Rules, SettingKind.WholeNumber, "15"), (grouping.Group, grouping.Section, grouping.Kind, grouping.Default));
    }

    [Fact]
    public void Definitions_QuietPeriod_IsFiveMinutesUnderIncidentsFrom0To60()
    {
        var quiet = Settings().Definitions.Single(definition => definition.Key == "Veyra:Alerting:Incidents:QuietMinutes");

        Assert.Equal(
            ("Incidents", SettingSection.Rules, SettingKind.WholeNumber, "5", (double?)0, (double?)60),
            (quiet.Group, quiet.Section, quiet.Kind, quiet.Default, quiet.Minimum, quiet.Maximum));
        Assert.False(string.IsNullOrWhiteSpace(quiet.Help));
    }

    [Fact]
    public void Validate_NoQuietPeriod_HasNoProblems()
    {
        var problems = Settings().Validate(Configuration(("Veyra:Alerting:Incidents:QuietMinutes", "0")));

        Assert.DoesNotContain("Veyra:Alerting:Incidents:QuietMinutes", problems.Select(problem => problem.Key));
    }

    private static AlertingSettings Settings() => new([new AlertingOptionsRules()]);

    private static IConfiguration Configuration(params (string Key, string Value)[] values) =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(values.Select(value => KeyValuePair.Create(value.Key, (string?)value.Value)))
            .Build();
}
