using System.Text;
using Veyra.Core.Uptime;
using Veyra.Uptime.Services;

namespace Veyra.Uptime.Tests.Services;

public sealed class ServiceEventReaderTests
{
    private static readonly DateTimeOffset _at = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    /// <summary>The binary part of an event as Windows writes it: UTF-16 text, as hexadecimal digits.</summary>
    private static string Binary(string text) =>
        Convert.ToHexString(Encoding.Unicode.GetBytes(text + "\0"));

    private static ServiceEventReport Event(string id, params (string Key, string Value)[] attributes)
    {
        var all = attributes.ToDictionary(pair => pair.Key, pair => pair.Value);
        all["windows.event.id"] = id;

        return new ServiceEventReport("production", "WIN-01", all, _at);
    }

    [Fact]
    public void TryRead_EnteredRunning_ReadsTheKeyNameAndStateFromTheBinaryPart()
    {
        var report = Event(
            "7036",
            ("windows.service.param1", "Druckwarteschlange"),
            ("windows.service.param2", "Ausgeführt"),
            ("windows.service.binary", Binary("Spooler/4")));

        Assert.True(ServiceEventReader.TryRead(report, out var read));
        Assert.Equal("Spooler", read.Key);
        Assert.Equal("Druckwarteschlange", read.Display);
        Assert.Equal(ServiceChange.Running, read.Change);
        Assert.Equal("win-01", read.Host);
        Assert.Equal(_at, read.At);
    }

    [Fact]
    public void TryRead_EnteredStopped_IsStopped()
    {
        var report = Event(
            "7036",
            ("windows.service.param1", "Print Spooler"),
            ("windows.service.param2", "stopped"),
            ("windows.service.binary", Binary("Spooler/1")));

        Assert.True(ServiceEventReader.TryRead(report, out var read));
        Assert.Equal(ServiceChange.Stopped, read.Change);
    }

    [Fact]
    public void TryRead_NoBinaryPart_FallsBackToTheEnglishWords()
    {
        var report = Event(
            "7036",
            ("windows.service.param1", "Print Spooler"),
            ("windows.service.param2", "running"));

        Assert.True(ServiceEventReader.TryRead(report, out var read));
        Assert.Null(read.Key);
        Assert.Equal(ServiceChange.Running, read.Change);
    }

    [Theory]
    [InlineData("7031")]
    [InlineData("7034")]
    public void TryRead_EndedUnexpectedly_IsCrashed(string id)
    {
        var report = Event(id, ("windows.service.param1", "Print Spooler"));

        Assert.True(ServiceEventReader.TryRead(report, out var read));
        Assert.Equal(ServiceChange.Crashed, read.Change);
        Assert.Equal("Print Spooler", read.Display);
    }

    [Fact]
    public void TryRead_PendingState_IsNotAChange()
    {
        var report = Event(
            "7036",
            ("windows.service.param1", "Print Spooler"),
            ("windows.service.binary", Binary("Spooler/2")));

        Assert.False(ServiceEventReader.TryRead(report, out _));
    }

    [Fact]
    public void TryRead_OtherEvent_IsIgnored()
    {
        Assert.False(ServiceEventReader.TryRead(Event("7040", ("windows.service.param1", "Print Spooler")), out _));
    }

    [Fact]
    public void Matches_KeyOrDisplayNameInAnyCase_FindsTheService()
    {
        var read = new ServiceEvent("win-01", "Spooler", "Print Spooler", ServiceChange.Running, _at);

        Assert.True(read.Matches("spooler"));
        Assert.True(read.Matches("PRINT SPOOLER"));
        Assert.False(read.Matches("Spool"));
    }
}
