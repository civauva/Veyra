using System.Reflection;
using Veyra.Core.Security;

namespace Veyra.Core.Tests.Security;

/// <summary>The constant policy names stay the ones the areas build (ADR 0047).</summary>
public sealed class AreaPoliciesTests
{
    [Fact]
    public void Constants_EveryAreaAndLevel_HasItsPolicyAndNoOther()
    {
        var constants = typeof(AreaPolicies)
            .GetFields(BindingFlags.Public | BindingFlags.Static)
            .Where(field => field.IsLiteral && field.Name != nameof(AreaPolicies.AdvancedView))
            .Select(field => (string)field.GetRawConstantValue()!)
            .Order(StringComparer.Ordinal);
        var built = AccessAreas.All
            .SelectMany(area => new[] { AreaLevel.View, AreaLevel.Edit }.Select(level => AccessAreas.Policy(area, level)))
            .Order(StringComparer.Ordinal);

        Assert.Equal(built, constants);
    }

    [Fact]
    public void TryParse_EveryAreasName_ReadsBackTheArea()
    {
        Assert.All(AccessAreas.All, area =>
        {
            Assert.True(AccessAreas.TryParse(AccessAreas.Name(area), out var read));
            Assert.Equal(area, read);
        });
        Assert.False(AccessAreas.TryParse("everything", out _));
    }

    [Fact]
    public void Name_TopologyMaps_IsHyphenatedApartFromTheDependencyMap()
    {
        Assert.Equal(("topology-maps", "topology"), (AccessAreas.Name(AccessArea.TopologyMaps), AccessAreas.Name(AccessArea.Topology)));
        Assert.Equal("veyra.area.topology-maps.edit", AreaPolicies.TopologyMapsEdit);
    }

    [Fact]
    public void Sees_ListedEnvironments_SeesOnlyThoseAndNotRecordsWithoutOne()
    {
        var access = CallerAccess.Nobody with { Environments = new HashSet<string> { "production" } };

        Assert.Equal((true, false, false), (access.Sees("production"), access.Sees("staging"), access.Sees(null)));
        Assert.True(CallerAccess.Everything.Sees(null));
    }
}
