using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.ErrorRates;

/// <summary>Returns whatever rates a test sets, and remembers the window it was asked for.</summary>
internal sealed class FakeLogRates : ILogRates
{
    public IReadOnlyList<ServiceLogRate> Rates { get; set; } = [];

    public (DateTimeOffset Start, DateTimeOffset End)? LastWindow { get; private set; }

    /// <summary>Makes every read fail, as a broken query would.</summary>
    public bool Fails { get; set; }

    public Task<IReadOnlyList<ServiceLogRate>> GetServiceRatesAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        CancellationToken cancellationToken)
    {
        LastWindow = (windowStart, windowEnd);

        if (Fails)
        {
            throw new InvalidOperationException("The rates could not be read.");
        }

        return Task.FromResult(Rates);
    }
}
