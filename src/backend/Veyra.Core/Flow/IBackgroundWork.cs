namespace Veyra.Core.Flow;

/// <summary>
/// Where Veyra's background work says it ran (ADR 0045): alert evaluation, notification delivery, storage
/// maintenance, and the like. Each module's services call <see cref="Ran"/> after every run; the Query module keeps
/// the latest in memory and shows them on the Data flow screen.
/// </summary>
/// <remarks>An implementation must return at once and never throw: it must not slow or stop the work.</remarks>
public interface IBackgroundWork
{
    /// <summary>Records one finished run.</summary>
    /// <param name="run">The run.</param>
    void Ran(BackgroundRun run);

    /// <summary>The latest run of each piece of work, in the order they first ran.</summary>
    /// <returns>The runs.</returns>
    IReadOnlyList<BackgroundRun> List();
}
