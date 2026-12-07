using Veyra.Alerting.Advice;
using Veyra.Core.Security;

namespace Veyra.Alerting.Tests.Advice;

/// <summary>The sources of the Advice list and the area each needs (ADR 0047, ADR 0067).</summary>
public class AdviceSourcesTests
{
    [Theory]
    [InlineData("tuning", "Tuning")]
    [InlineData(" NPlusOne ", "NPlusOne")]
    [InlineData("SQLSERVER", "SqlServer")]
    public void TryParse_SourceInAnyCase_SpellsItAsTheListDoes(string word, string expected)
    {
        Assert.True(AdviceSources.TryParse(word, out var source));
        Assert.Equal(expected, source);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Issue")]
    [InlineData(null)]
    public void TryParse_AnythingElse_IsRefused(string? word)
    {
        Assert.False(AdviceSources.TryParse(word, out _));
    }

    [Fact]
    public void Readable_PersonWithSomeAreas_KeepsTheSourcesOfThoseAreas()
    {
        var access = CallerAccess.Nobody with
        {
            Levels = new Dictionary<AccessArea, AreaLevel>
            {
                [AccessArea.Traces] = AreaLevel.View,
                [AccessArea.Databases] = AreaLevel.Edit,
            },
        };

        Assert.Equal(["NPlusOne", "SqlServer", "Tuning"], AdviceSources.Readable([], access));
        Assert.Equal(["Tuning"], AdviceSources.Readable(["Alert", "Tuning"], access));
        Assert.Empty(AdviceSources.Readable([], CallerAccess.Nobody));
    }
}
