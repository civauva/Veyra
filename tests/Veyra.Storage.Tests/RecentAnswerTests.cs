using Microsoft.Extensions.Time.Testing;

namespace Veyra.Storage.Tests;

public class RecentAnswerTests
{
    private static readonly TimeSpan _keepFor = TimeSpan.FromSeconds(10);

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 2, 16, 0, 0, TimeSpan.Zero));

    [Fact]
    public async Task GetAsync_TwoCallersWhileReading_ReadOnce()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);
        var reads = 0;
        var result = new TaskCompletionSource<int>();

        var first = answer.GetAsync(_ => { reads++; return result.Task; }, default);
        var second = answer.GetAsync(_ => { reads++; return result.Task; }, default);
        result.SetResult(42);

        Assert.Equal((42, 42, 1), (await first, await second, reads));
    }

    [Fact]
    public async Task GetAsync_AgainWithinItsTime_AnswersWithoutReading()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);
        var reads = 0;
        await answer.GetAsync(_ => Task.FromResult(++reads), default);
        _clock.Advance(_keepFor - TimeSpan.FromMilliseconds(1));

        var again = await answer.GetAsync(_ => Task.FromResult(++reads), default);

        Assert.Equal((1, 1), (again, reads));
    }

    [Fact]
    public async Task GetAsync_AfterItsTime_ReadsAgain()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);
        var reads = 0;
        await answer.GetAsync(_ => Task.FromResult(++reads), default);
        _clock.Advance(_keepFor);

        var again = await answer.GetAsync(_ => Task.FromResult(++reads), default);

        Assert.Equal((2, 2), (again, reads));
    }

    [Fact]
    public async Task GetAsync_AfterForget_ReadsAgain()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);
        var reads = 0;
        await answer.GetAsync(_ => Task.FromResult(++reads), default);

        answer.Forget();
        var again = await answer.GetAsync(_ => Task.FromResult(++reads), default);

        Assert.Equal((2, 2), (again, reads));
    }

    [Fact]
    public async Task GetAsync_ReadFailed_NextCallReadsAgain()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => answer.GetAsync(_ => Task.FromException<int>(new InvalidOperationException()), default));
        var again = await answer.GetAsync(_ => Task.FromResult(7), default);

        Assert.Equal(7, again);
    }

    [Fact]
    public async Task GetAsync_OneCallerGivesUp_TheOthersStillGetTheAnswer()
    {
        var answer = new RecentAnswer<int>(_clock, _keepFor);
        var result = new TaskCompletionSource<int>();
        using var giveUp = new CancellationTokenSource();
        CancellationToken readWith = default;

        var leaving = answer.GetAsync(
            token =>
            {
                readWith = token;
                return result.Task;
            },
            giveUp.Token);
        var staying = answer.GetAsync(_ => result.Task, default);
        await giveUp.CancelAsync();
        result.SetResult(5);

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => leaving);
        Assert.Equal(5, await staying);
        // The shared read is not tied to the caller that started it.
        Assert.False(readWith.CanBeCanceled);
    }
}
