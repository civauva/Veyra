using Veyra.Access.Keys;

namespace Veyra.Access.Tests.Keys;

/// <summary>
/// What a browser app may be saved with (ADR 0038): its service, environment, sites, and limits.
/// </summary>
public class BrowserAppRulesTests
{
    [Fact]
    public void Normalize_Sites_AreLowerCaseOriginsWithoutDuplicatesOrDefaultPorts()
    {
        var input = Input() with
        {
            Origins = ["HTTPS://App.Example.com/", "https://app.example.com:443", "http://localhost:5000"],
        };

        var normalized = BrowserAppRules.Normalize(input);

        Assert.Equal(["https://app.example.com", "http://localhost:5000"], normalized.Origins);
    }

    [Theory]
    [InlineData("app.example.com")]
    [InlineData("https://app.example.com/path")]
    [InlineData("https://app.example.com/?query=1")]
    [InlineData("ftp://app.example.com")]
    [InlineData("https://user@app.example.com")]
    [InlineData("*")]
    [InlineData("null")]
    public void Normalize_SiteThatIsNotAnOrigin_IsRefused(string origin)
    {
        var input = Input() with { Origins = [origin] };

        var refused = Assert.Throws<AccessValidationException>(() => BrowserAppRules.Normalize(input));

        Assert.Contains(origin, refused.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Normalize_NoSite_IsRefused()
    {
        Assert.Throws<AccessValidationException>(() => BrowserAppRules.Normalize(Input() with { Origins = [] }));
    }

    [Fact]
    public void Normalize_NoSiteWithLocalDevelopment_IsKept()
    {
        // ADR 0087: a front end for a developer's own machine needs no site.
        var normalized = BrowserAppRules.Normalize(Input() with { Origins = [], AllowLocalDevelopment = true });

        Assert.Empty(normalized.Origins);
        Assert.True(normalized.AllowLocalDevelopment);
    }

    [Fact]
    public void Normalize_MoreThanTwentySites_IsRefused()
    {
        var origins = Enumerable.Range(1, 21).Select(number => $"https://site{number}.example.com").ToArray();

        Assert.Throws<AccessValidationException>(() => BrowserAppRules.Normalize(Input() with { Origins = origins }));
    }

    [Theory]
    [InlineData(0, 20_000)]
    [InlineData(600, 0)]
    [InlineData(100_001, 200_000)]
    [InlineData(600, 1_000_001)]
    [InlineData(700, 600)]
    public void Normalize_LimitOutOfRange_IsRefused(int visitor, int app)
    {
        var input = Input() with { VisitorRecordsPerMinute = visitor, AppRecordsPerMinute = app };

        Assert.Throws<AccessValidationException>(() => BrowserAppRules.Normalize(input));
    }

    [Theory]
    [InlineData("", "production")]
    [InlineData("vpower-web", "")]
    [InlineData("vpower web", "production")]
    public void Normalize_MissingOrSpacedServiceOrEnvironment_IsRefused(string service, string environment)
    {
        var input = Input() with { Service = service, Environment = environment };

        Assert.Throws<AccessValidationException>(() => BrowserAppRules.Normalize(input));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(100.5)]
    public void Normalize_TraceRateOutOfRange_IsRefused(double percent)
    {
        Assert.Throws<AccessValidationException>(() =>
            BrowserAppRules.Normalize(Input() with { TraceRatePercent = percent }));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(2.5)]
    [InlineData(100)]
    public void Normalize_TraceRateFromZeroToAHundred_IsKept(double percent)
    {
        Assert.Equal(percent, BrowserAppRules.Normalize(Input() with { TraceRatePercent = percent }).TraceRatePercent);
    }

    [Fact]
    public void Normalize_NameAndServiceWithSpaceAround_AreTrimmed()
    {
        var normalized = BrowserAppRules.Normalize(Input() with { Name = "  VPower 2 ", Service = " vpower-web " });

        Assert.Equal("VPower 2", normalized.Name);
        Assert.Equal("vpower-web", normalized.Service);
    }

    private static BrowserAppInput Input() => new(
        Name: "VPower 2",
        Service: "vpower-web",
        Environment: "production",
        Origins: ["https://app.example.com"],
        VisitorRecordsPerMinute: 600,
        AppRecordsPerMinute: 20_000);
}
