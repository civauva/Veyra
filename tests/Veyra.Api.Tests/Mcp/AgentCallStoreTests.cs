using Microsoft.Extensions.DependencyInjection;
using Veyra.Mcp.Calls;
using Veyra.Testing;

namespace Veyra.Api.Tests.Mcp;

/// <summary>What Veyra keeps of an AI agent's calls (ADR 0084), against PostgreSQL.</summary>
[Collection(PostgresGroup.Name)]
public class AgentCallStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task CleanAsync_OldCallsAndAnswers_ForgetsAnswersPast7DaysAndCallsPast90()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var store = factory.Services.GetRequiredService<AgentCallStore>();
        var gone = Call(_now.AddDays(-100));
        var older = Call(_now.AddDays(-10));
        var recent = Call(_now.AddDays(-1));

        foreach (var call in new[] { gone, older, recent })
        {
            await store.InsertAsync(call, default);
        }

        await store.CleanAsync(_now, default);

        Assert.Null(await store.FindAsync(gone.Id, default));
        Assert.Null((await store.FindAsync(older.Id, default))?.Answer);
        Assert.NotNull(await store.FindAsync(older.Id, default));
        Assert.Equal("{\"rows\":[]}", (await store.FindAsync(recent.Id, default))?.Answer);
    }

    private static AgentCall Call(DateTimeOffset at) => new(
        Guid.CreateVersion7(),
        at,
        Guid.CreateVersion7(),
        "triage",
        "search_logs",
        "{}",
        "answered",
        200,
        0,
        12,
        0,
        false,
        5,
        "{\"rows\":[]}");
}
