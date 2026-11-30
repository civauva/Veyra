namespace Veyra.Query.Code;

/// <summary>The lines around a stack frame, read from the service's repository (ADR 0034).</summary>
/// <param name="Service">The service whose code source was read.</param>
/// <param name="Provider">Where the repository is kept.</param>
/// <param name="Repository">The repository.</param>
/// <param name="Path">The file's path in the repository.</param>
/// <param name="Revision">The commit or branch read.</param>
/// <param name="IsCommit">
/// Whether the revision is the commit the record named, so the lines are the ones that ran; on a branch they may
/// differ.
/// </param>
/// <param name="Line">The frame's line.</param>
/// <param name="FirstLine">The number of the first of <paramref name="Lines"/>.</param>
/// <param name="Lines">Seven lines before the frame's line, the line, and seven after, as the file has them.</param>
public sealed record CodeResponse(
    string Service,
    CodeProvider Provider,
    string Repository,
    string Path,
    string Revision,
    bool IsCommit,
    int Line,
    int FirstLine,
    IReadOnlyList<string> Lines);
