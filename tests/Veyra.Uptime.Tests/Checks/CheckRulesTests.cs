using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;

namespace Veyra.Uptime.Tests.Checks;

public sealed class CheckRulesTests
{
    private static CheckInput Http(string target = "https://shop.example.com/health") =>
        new("production", "Shop", CheckKinds.Http, target);

    [Fact]
    public void Validate_HttpWithNothingElse_TakesTheDefaults()
    {
        var (settings, problems) = CheckRules.Validate(Http());

        Assert.Empty(problems);
        Assert.NotNull(settings);
        Assert.Equal("200-399", settings.ExpectStatus);
        Assert.Equal(60, settings.IntervalSeconds);
        Assert.Equal(10, settings.TimeoutSeconds);
        Assert.Equal(2, settings.FailuresToDown);
        Assert.True(settings.Enabled);
    }

    [Theory]
    [InlineData("shop.example.com")]
    [InlineData("ftp://shop.example.com")]
    [InlineData("https://user:secret@shop.example.com")]
    public void Validate_HttpTargetNotAPlainWebAddress_IsRefused(string target)
    {
        var (settings, problems) = CheckRules.Validate(Http(target));

        Assert.Null(settings);
        Assert.Contains("target", problems.Keys);
    }

    [Theory]
    [InlineData("200", 200, 200)]
    [InlineData("200-299", 200, 299)]
    [InlineData(" 401 ", 401, 401)]
    public void Validate_StatusRange_IsRead(string range, int low, int high)
    {
        var (settings, _) = CheckRules.Validate(Http() with { ExpectStatus = range });

        Assert.NotNull(settings);
        Assert.True(StatusRange.TryParse(settings.ExpectStatus, out var parsed));
        Assert.Equal(low, parsed.Low);
        Assert.Equal(high, parsed.High);
    }

    [Theory]
    [InlineData("99")]
    [InlineData("300-200")]
    [InlineData("2xx")]
    public void Validate_StatusRangeOutsideHttp_IsRefused(string range)
    {
        var (_, problems) = CheckRules.Validate(Http() with { ExpectStatus = range });

        Assert.Contains("expectStatus", problems.Keys);
    }

    [Theory]
    [InlineData("db-01:5432")]
    [InlineData("10.0.0.5:1433")]
    [InlineData("[2001:db8::1]:443")]
    public void Validate_TcpHostAndPort_IsAccepted(string target)
    {
        var (settings, problems) = CheckRules.Validate(new CheckInput("production", "Db", CheckKinds.Tcp, target));

        Assert.Empty(problems);
        Assert.NotNull(settings);
    }

    [Theory]
    [InlineData("db-01")]
    [InlineData("db-01:0")]
    [InlineData("db-01:70000")]
    [InlineData("db 01:80")]
    public void Validate_TcpWithoutAPort_IsRefused(string target)
    {
        var (_, problems) = CheckRules.Validate(new CheckInput("production", "Db", CheckKinds.Tcp, target));

        Assert.Contains("target", problems.Keys);
    }

    [Fact]
    public void Validate_DnsExpectingSomethingNotAnAddress_IsRefused()
    {
        var input = new CheckInput("production", "Name", CheckKinds.Dns, "shop.example.com")
        {
            ExpectAddress = "not-an-address",
        };

        var (_, problems) = CheckRules.Validate(input);

        Assert.Contains("expectAddress", problems.Keys);
    }

    [Fact]
    public void Validate_WindowsServiceWithoutAService_IsRefused()
    {
        var (_, problems) = CheckRules.Validate(
            new CheckInput("production", "Spooler", CheckKinds.WindowsService, "win-01"));

        Assert.Contains("service", problems.Keys);
    }

    [Fact]
    public void Validate_WindowsService_KeepsTheHostInLowerCaseAndNeedsNoInterval()
    {
        var (settings, problems) = CheckRules.Validate(
            new CheckInput("production", "Spooler", CheckKinds.WindowsService, "WIN-01") { Service = "Spooler" });

        Assert.Empty(problems);
        Assert.NotNull(settings);
        Assert.Equal("win-01", settings.Target);
        Assert.Equal(1, settings.FailuresToDown);
    }

    [Theory]
    [InlineData(19, 10)]
    [InlineData(3601, 10)]
    [InlineData(30, 30)]
    public void Validate_IntervalOutsideItsRangeOrNotAboveTheTimeout_IsRefused(int interval, int timeout)
    {
        var (_, problems) = CheckRules.Validate(Http() with { IntervalSeconds = interval, TimeoutSeconds = timeout });

        Assert.NotEmpty(problems);
    }

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    public void Validate_NoName_IsRefused(string name)
    {
        var (_, problems) = CheckRules.Validate(Http() with { Name = name });

        Assert.Contains("name", problems.Keys);
    }

    [Fact]
    public void Validate_UnknownKind_IsRefused()
    {
        var (_, problems) = CheckRules.Validate(Http() with { Kind = "smtp" });

        Assert.Contains("kind", problems.Keys);
    }

    [Fact]
    public void Validate_WatchesAService_IsKeptWithItsKindInLowerCase()
    {
        var (settings, problems) = CheckRules.Validate(Http() with { Watches = new(" Service ", " shop-api ") });

        Assert.Empty(problems);
        Assert.Equal(new CheckWatches(CheckWatches.Service, "shop-api"), settings!.Watches);
    }

    [Fact]
    public void Validate_WatchesNothing_HasNoWatches()
    {
        var (settings, _) = CheckRules.Validate(Http() with { Watches = new("", " ") });

        Assert.Null(settings!.Watches);
    }

    [Theory]
    [InlineData("database", "orders")]
    [InlineData("service", "")]
    [InlineData("", "shop-api")]
    public void Validate_WatchesSomethingElseOrNoName_IsRefused(string kind, string name)
    {
        var (settings, problems) = CheckRules.Validate(Http() with { Watches = new(kind, name) });

        Assert.Null(settings);
        Assert.Contains("watches", problems.Keys);
    }

    [Fact]
    public void Validate_WindowsService_WatchesItsHostWhateverWasSent()
    {
        var input = new CheckInput("production", "Spooler", CheckKinds.WindowsService, "WIN-01")
        {
            Service = "Spooler",
            Watches = new(CheckWatches.Service, "shop-api"),
        };

        var (settings, problems) = CheckRules.Validate(input);

        Assert.Empty(problems);
        Assert.Equal(new CheckWatches(CheckWatches.Host, "win-01"), settings!.Watches);
    }
}
