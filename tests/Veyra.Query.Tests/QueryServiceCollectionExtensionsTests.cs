using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Veyra.Core.Maintenance;

namespace Veyra.Query.Tests;

public class QueryServiceCollectionExtensionsTests
{
    [Fact]
    public void AddVeyraQuery_UsesDefaultsWhenSectionMissing()
    {
        var configuration = new ConfigurationBuilder().Build();

        using var provider = new ServiceCollection()
            .AddVeyraQuery(configuration)
            .BuildServiceProvider();

        var options = provider.GetRequiredService<IOptions<QueryOptions>>().Value;

        Assert.Equal(1_000, options.MaxPageSize);
        Assert.Equal(100_000, options.MaxExportRecords);
        Assert.Equal(150_000, options.MaxCheckedRecords);
    }

    [Fact]
    public void AddVeyraQuery_ClearingTelemetry_ForgetsWhatTheModuleKeptOfIt()
    {
        var services = new ServiceCollection().AddVeyraQuery(new ConfigurationBuilder().Build());

        // The home, the block relations, and the plan regressions keep what they read for a while (VEY-59).
        Assert.Contains(
            services,
            service => service.ServiceType == typeof(ITelemetryClearer)
                && service.ImplementationType == typeof(QueryCaches));
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    [InlineData(10_000_000, true)]
    [InlineData(10_000_001, false)]
    public void Validate_MaxExportRecords_IsBetweenOneAndTenMillion(int records, bool valid)
    {
        var result = new QueryOptionsRules().Validate(null, new QueryOptions { MaxExportRecords = records });

        Assert.Equal(valid, result.Succeeded);
    }

    [Theory]
    [InlineData(999, false)]
    [InlineData(1_000, true)]
    [InlineData(10_000_000, true)]
    [InlineData(10_000_001, false)]
    public void Validate_MaxCheckedRecords_IsBetweenOneThousandAndTenMillion(int records, bool valid)
    {
        var result = new QueryOptionsRules().Validate(null, new QueryOptions { MaxCheckedRecords = records });

        Assert.Equal(valid, result.Succeeded);
    }
}
