namespace Veyra.Query.Code;

/// <summary>The lines around a frame, as read from the repository (ADR 0034).</summary>
/// <param name="Path">The file's path in the repository.</param>
/// <param name="Revision">The commit or branch read.</param>
/// <param name="IsCommit">Whether <paramref name="Revision"/> is a commit, so the lines are the ones that ran.</param>
/// <param name="Line">The frame's line.</param>
/// <param name="FirstLine">The number of the first line returned.</param>
/// <param name="Lines">The lines, without their line endings.</param>
internal sealed record CodeLines(
    string Path,
    string Revision,
    bool IsCommit,
    int Line,
    int FirstLine,
    IReadOnlyList<string> Lines);
