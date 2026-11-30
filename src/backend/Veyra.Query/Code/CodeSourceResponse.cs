namespace Veyra.Query.Code;

/// <summary>A code source as the API returns it: everything but its token, which never comes back (ADR 0034).</summary>
/// <param name="Id">The code source's ID.</param>
/// <param name="Service">The service it explains.</param>
/// <param name="Provider">Where the repository is kept.</param>
/// <param name="ServerUrl">The provider's own server, or <see langword="null"/> for its cloud.</param>
/// <param name="Repository">The repository as the provider names it.</param>
/// <param name="Branch">The branch read when a record names no commit.</param>
/// <param name="TracePrefix">The build machine's folder in front of the repository's paths in traces.</param>
/// <param name="RepositoryFolder">The folder in the repository the traces' paths start in.</param>
/// <param name="HasToken">Whether a token is stored.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
public sealed record CodeSourceResponse(
    Guid Id,
    string Service,
    CodeProvider Provider,
    Uri? ServerUrl,
    string Repository,
    string Branch,
    string TracePrefix,
    string RepositoryFolder,
    bool HasToken,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
