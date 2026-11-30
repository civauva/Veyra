namespace Veyra.Ingestion.Flow;

/// <summary>
/// A count kept in slots of equal width, so the last few seconds or minutes can be added up without keeping every
/// event. Old slots are reused as time moves on. Not thread-safe: <see cref="IngestionFlow"/> holds its lock.
/// </summary>
/// <param name="slots">How many slots it keeps.</param>
/// <param name="width">How long each slot covers.</param>
internal sealed class RollingCount(int slots, TimeSpan width)
{
    private readonly long[] _numbers = new long[slots];

    private readonly long[] _counts = new long[slots];

    /// <summary>Adds to the slot of a moment.</summary>
    /// <param name="now">The moment.</param>
    /// <param name="count">How much to add.</param>
    public void Add(DateTimeOffset now, long count)
    {
        var number = Number(now);
        var index = (int)(number % slots);

        if (_numbers[index] != number)
        {
            _numbers[index] = number;
            _counts[index] = 0;
        }

        _counts[index] += count;
    }

    /// <summary>Adds up the last slots, the current one included.</summary>
    /// <param name="now">The moment.</param>
    /// <param name="last">How many slots back, at most all of them.</param>
    /// <returns>The sum.</returns>
    public long Sum(DateTimeOffset now, int last)
    {
        var newest = Number(now);
        var sum = 0L;

        for (var number = newest - Math.Min(last, slots) + 1; number <= newest; number++)
        {
            var index = (int)(number % slots);

            if (_numbers[index] == number)
            {
                sum += _counts[index];
            }
        }

        return sum;
    }

    private long Number(DateTimeOffset now) => now.UtcTicks / width.Ticks;
}
