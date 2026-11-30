using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;

namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// Runs the rule for N+1 queries (VEY-99, ADR 0035): every five minutes, the busiest services' newest requests of the
/// last 15 minutes are read through <see cref="ITraceSearch.RouteCallsAsync"/>, and each route and statement that one
/// request ran ten times or more raises a caution on its service. The same reads keep the findings (ADR 0039), with
/// the rule on or off.
/// </summary>
/// <remarks>
/// The services and their environments come from the log rates, as the error-rate rule's do, because the trace reads
/// name no environment. A service that sends traces and no logs is not watched.
/// </remarks>
/// <param name="rates">The services that logged in the window, with their environments.</param>
/// <param name="traces">Reads what each service's requests called.</param>
/// <param name="store">The open alerts of the rule.</param>
/// <param name="transitions">Opens, keeps, and closes alerts.</param>
/// <param name="findings">Keeps what each read found.</param>
/// <param name="options">The rule's switch and level, read on every run.</param>
/// <param name="clock">The current time.</param>
internal sealed class NPlusOneEvaluator(
    ILogRates rates,
    ITraceSearch traces,
    AlertStore store,
    AlertTransitions transitions,
    NPlusOneFindingStore findings,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock)
{
    private DateTimeOffset? _lastRun;

    /// <summary>
    /// Reads the busiest services, when the rule or the findings are on and five minutes have passed since the last
    /// read, then keeps the findings and brings the alerts up to date.
    /// </summary>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>A task that completes when the alerts are up to date.</returns>
    public async Task EvaluateAsync(CancellationToken cancellationToken)
    {
        var settings = options.CurrentValue.NPlusOne;
        var now = clock.GetUtcNow();

        if ((!settings.Enabled && !settings.Findings) || (_lastRun is { } last && now - last < NPlusOneRule.Interval))
        {
            return;
        }

        _lastRun = now;

        var services = (await rates.GetServiceRatesAsync(now - NPlusOneRule.Window, now, cancellationToken))
            .OrderByDescending(rate => rate.Total)
            .ThenBy(rate => rate.ServiceName, StringComparer.Ordinal)
            .Take(NPlusOneRule.MaxServices)
            .Select(rate => new ServiceKey(rate.Environment, rate.ServiceName))
            .ToList();
        var found = new Dictionary<AlertKey, RouteCall>();

        foreach (var service in services)
        {
            var query = new TraceQuery(
                now - NPlusOneRule.Window,
                now,
                [service.Name],
                service.Environment is { } environment ? [environment] : null);
            var calls = await traces.RouteCallsAsync(query, NPlusOneRule.MaxRequests, cancellationToken);
            var repeated = calls.Calls.Where(call => NPlusOneRule.Judge(call, settings.Calls) is not null).ToList();

            if (settings.Findings)
            {
                await findings.RecordAsync(service.Environment, service.Name, repeated, now, cancellationToken);
            }

            foreach (var call in repeated)
            {
                found.TryAdd(new AlertKey(service, NPlusOneRule.Part(call)), call);
            }
        }

        if (settings.Findings)
        {
            await findings.DeleteBeforeAsync(now - NPlusOneFindingStore.Kept, cancellationToken);
        }

        if (!settings.Enabled)
        {
            return;
        }

        // An open alert of a service that was read is judged too, so it closes when the repeats are gone. One of a
        // service that was not read this time stays as it is.
        var read = services.ToHashSet();
        var open = (await store.ListOpenAsync(AlertRules.NPlusOne, cancellationToken))
            .Where(alert => alert.Subject.Kind == AlertBlockKind.Service)
            .ToDictionary(alert => new AlertKey(
                new ServiceKey(alert.Environment, alert.Subject.Name),
                alert.Subject.Part ?? string.Empty));

        foreach (var key in found.Keys.Union(open.Keys.Where(key => read.Contains(key.Service))))
        {
            var call = found.GetValueOrDefault(key);
            var verdict = new RuleVerdict(
                AlertRules.NPlusOne,
                key.Service.Environment,
                new AlertSubject(AlertBlockKind.Service, key.Service.Name, key.Part),
                call is null ? null : NPlusOneRule.Judge(call, settings.Calls),
                call?.MostPerRequest ?? 0,
                settings.Calls,
                NPlusOneRule.Window);

            await transitions.ApplyAsync(verdict, open.GetValueOrDefault(key), now, cancellationToken);
        }
    }

    private sealed record ServiceKey(string? Environment, string Name);

    private sealed record AlertKey(ServiceKey Service, string Part);
}
