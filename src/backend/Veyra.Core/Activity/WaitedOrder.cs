namespace Veyra.Core.Activity;

/// <summary>
/// The order the store sorts and cuts the statements that waited by, ties by query hash, so a cut never drops a
/// statement that belongs before one it keeps.
/// </summary>
/// <param name="Column">The figure.</param>
/// <param name="Descending">Whether the largest come first.</param>
public sealed record WaitedOrder(WaitedColumn Column, bool Descending)
{
    /// <summary>The longest waited first.</summary>
    public static WaitedOrder MostWaited { get; } = new(WaitedColumn.Waited, true);
}
