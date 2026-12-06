namespace Veyra.Storage;

/// <summary>
/// One answer shared by every caller for a short time (VEY-172). Callers that ask while it is being read wait for that
/// read, and callers soon after get it again, so a burst of screens asking the same question in the same second costs
/// the database one read instead of one each. On a small server the burst otherwise queues for the processor and every
/// read in it takes many times longer.
/// </summary>
/// <remarks>
/// The shared read runs without the caller's cancellation, so a caller that gives up never cancels it for the others;
/// it ends on its own, as every statement is bounded by its command timeout. A failed read is not kept: the next caller
/// reads again.
/// </remarks>
/// <typeparam name="T">The answer.</typeparam>
/// <param name="clock">The clock, so tests control how long an answer is kept.</param>
/// <param name="keepFor">How long a finished answer is given again before it is read anew.</param>
internal sealed class RecentAnswer<T>(TimeProvider clock, TimeSpan keepFor)
{
    private readonly Lock _gate = new();

    private Task<T>? _answer;

    private DateTimeOffset _askedAt;

    /// <summary>
    /// The answer being read, or read less than <c>keepFor</c> ago; otherwise a new read.
    /// </summary>
    /// <param name="read">Reads the answer. It is given no cancellation, as other callers share it.</param>
    /// <param name="cancellationToken">Stops this caller's wait, not the read.</param>
    /// <returns>The answer.</returns>
    public Task<T> GetAsync(Func<CancellationToken, Task<T>> read, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(read);

        Task<T> answer;

        lock (_gate)
        {
            var now = clock.GetUtcNow();
            var stale = _answer is null
                || _answer.IsFaulted
                || _answer.IsCanceled
                || (_answer.IsCompleted && now - _askedAt >= keepFor);

            if (stale)
            {
                _answer = read(CancellationToken.None);
                _askedAt = now;
            }

            answer = _answer!;
        }

        return answer.WaitAsync(cancellationToken);
    }

    /// <summary>
    /// Drops the answer, so the next caller reads anew: called when the owner knows the answer changed, such as when a
    /// new block starts sending. Callers already waiting still get the read they wait for.
    /// </summary>
    public void Forget()
    {
        lock (_gate)
        {
            _answer = null;
        }
    }
}
