namespace Veyra.Query.Waits.Api;

/// <summary>One row of the waits by hour: a wait type, or a category of them.</summary>
/// <param name="Key">The wait type as SQL Server names it, such as <c>LCK_M_U</c>, or the category, such as <c>Lock</c>.</param>
/// <param name="Category">Its category in plain words, such as <c>Lock</c> or <c>Disk read</c>.</param>
/// <param name="Simple">What it means in a few words, such as <c>waits for a lock another session holds</c>.</param>
/// <param name="Types">The wait types the row stands for, to send as <c>type</c> when cells of it are picked.</param>
/// <param name="Seconds">The seconds waited over the window.</param>
/// <param name="AverageSeconds">The average seconds of a step that has a value, the row's usual; null without any.</param>
/// <param name="Cells">The seconds waited per step, in the order of the starts; null where the server sent nothing.</param>
/// <param name="System">Whether it is an idle wait of the server's background tasks, listed only when asked (VEY-64).</param>
public sealed record WaitRowResponse(
    string Key,
    string Category,
    string Simple,
    IReadOnlyList<string> Types,
    double Seconds,
    double? AverageSeconds,
    IReadOnlyList<double?> Cells,
    bool System);
