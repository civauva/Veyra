using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Veyra.Testing;

namespace Veyra.Api.Tests;

/// <summary>
/// The test host itself: tests that run an alert rule must be the only ones running it, or a slow machine has the
/// background run's first pass open the same alert beside the test's own (VEY-265).
/// </summary>
[Collection(PostgresGroup.Name)]
public class VeyraApiFactoryTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Services_AlertRules_RunOnlyWhenATestRunsThem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);

        var hosted = factory.Services.GetServices<IHostedService>().Select(service => service.GetType().Name);

        Assert.DoesNotContain("AlertEvaluation", hosted);
    }
}
