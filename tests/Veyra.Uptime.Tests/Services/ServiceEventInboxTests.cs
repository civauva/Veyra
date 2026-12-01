using System.Text;
using Veyra.Core.Uptime;
using Veyra.Testing;
using Veyra.Uptime.Checks;
using Veyra.Uptime.Services;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Tests.Services;

[Collection(PostgresGroup.Name)]
public sealed class ServiceEventInboxTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    private static ServiceEventReport Event(string host, string key, int state, DateTimeOffset at) =>
        new(
            "production",
            host,
            new Dictionary<string, string>
            {
                ["windows.event.id"] = "7036",
                ["windows.service.param1"] = key + " display",
                ["windows.service.binary"] = Convert.ToHexString(Encoding.Unicode.GetBytes($"{key}/{state}\0")),
            },
            at);

    [Fact]
    public async Task ApplyAsync_HistoryOfTheService_EndsInItsNewestStateWithTheOutageBetween()
    {
        var store = new CheckStore(await postgres.CreateMigratedDatabaseAsync(new UptimeMigrations()));
        var check = await store.CreateAsync(
            new CheckSettings("production", "Spooler", CheckKinds.WindowsService, "win-01", "spooler", null, null,
                null, 60, 10, 1, true),
            "ana",
            _now,
            CancellationToken.None);

        // Sent out of order, with another service and another host mixed in, as a Collector reading the log may.
        IReadOnlyList<ServiceEventReport> history =
        [
            Event("WIN-01", "Spooler", 4, _now.AddMinutes(-30)),
            Event("WIN-01", "Spooler", 1, _now.AddMinutes(-50)),
            Event("WIN-01", "W3SVC", 1, _now.AddMinutes(-40)),
            Event("WIN-02", "Spooler", 1, _now.AddMinutes(-20)),
            Event("WIN-01", "Spooler", 4, _now.AddMinutes(-60)),
        ];

        var applied = await ServiceEventInbox.ApplyAsync(store, history, CancellationToken.None);
        var again = await ServiceEventInbox.ApplyAsync(store, history, CancellationToken.None);

        var stored = await store.GetAsync(check.Id, CancellationToken.None);
        var outage = Assert.Single(
            await store.ListOutagesAsync(check.Id, _now.AddHours(-2), _now, 10, CancellationToken.None));

        Assert.Equal(3, applied);
        Assert.Equal(0, again);
        Assert.Equal(UptimeState.Up, stored!.State);
        Assert.Equal(_now.AddMinutes(-30), stored.Since);
        Assert.Equal((_now.AddMinutes(-50), _now.AddMinutes(-30)), (outage.StartedAt, outage.EndedAt));
    }
}
