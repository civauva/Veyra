using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>The areas and quiet hours a channel takes, and what is refused (ADR 0065).</summary>
public class ChannelChoicesTests
{
    [Fact]
    public void Areas_NamesInAnyCaseAndOrder_AreEachOnceInTheTablesOrder()
    {
        var areas = ChannelChoices.Areas(["hosts", "Databases", "HOSTS"]);

        Assert.Equal([AlertArea.Databases, AlertArea.Hosts], areas);
    }

    [Fact]
    public void Areas_NoneNamed_IsEveryArea()
    {
        Assert.Null(ChannelChoices.Areas([]));
        Assert.Null(ChannelChoices.Areas(null));
    }

    [Fact]
    public void Areas_UnknownName_IsRefused()
    {
        var thrown = Assert.Throws<AlertingValidationException>(() => ChannelChoices.Areas(["Network"]));

        Assert.Contains("\"Network\" is not an area", thrown.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Quiet_SharedChannelWithAZone_KeepsTheTimesAndTheZone()
    {
        var quiet = ChannelChoices.Quiet(new QuietHoursInput("22:00", "07:00", "Europe/Berlin", true), shared: true);

        Assert.Equal(new QuietHours(new TimeOnly(22, 0), new TimeOnly(7, 0), "Europe/Berlin", true), quiet);
    }

    [Fact]
    public void Quiet_PersonalChannel_IgnoresTheZone()
    {
        var quiet = ChannelChoices.Quiet(new QuietHoursInput("22:00", "07:00", "Not/AZone", false), shared: false);

        Assert.Null(quiet!.TimeZone);
    }

    [Theory]
    [InlineData("10pm", "07:00", "Europe/Berlin", "not a time")]
    [InlineData("22:00", "24:00", "Europe/Berlin", "not a time")]
    [InlineData("22:00", "22:00", "Europe/Berlin", "different times")]
    [InlineData("22:00", "07:00", "Mars/Olympus", "not a time zone")]
    [InlineData("22:00", "07:00", null, "not a time zone")]
    public void Quiet_BrokenRule_IsRefused(string from, string until, string? zone, string expected)
    {
        var thrown = Assert.Throws<AlertingValidationException>(
            () => ChannelChoices.Quiet(new QuietHoursInput(from, until, zone, false), shared: true));

        Assert.Contains(expected, thrown.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Format_Time_IsHoursAndMinutes()
    {
        Assert.Equal("07:05", ChannelChoices.Format(new TimeOnly(7, 5)));
    }
}
