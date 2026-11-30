using Veyra.Core.Flow;

namespace Veyra.Query.Flow;

/// <summary>
/// Keeps the latest run of each piece of Veyra's background work in memory, for the Data flow screen (ADR 0045).
/// After a restart the board starts empty and fills as each piece runs again.
/// </summary>
internal sealed class BackgroundWorkBoard : IBackgroundWork
{
    private readonly Lock _gate = new();

    private readonly List<BackgroundRun> _runs = [];

    /// <inheritdoc/>
    public void Ran(BackgroundRun run)
    {
        ArgumentNullException.ThrowIfNull(run);

        lock (_gate)
        {
            var index = _runs.FindIndex(one => one.Id == run.Id);

            if (index < 0)
            {
                _runs.Add(run);
            }
            else
            {
                _runs[index] = run;
            }
        }
    }

    /// <inheritdoc/>
    public IReadOnlyList<BackgroundRun> List()
    {
        lock (_gate)
        {
            return [.. _runs];
        }
    }
}
