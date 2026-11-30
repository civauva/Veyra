namespace Veyra.Query.Code;

/// <summary>A service's repository, as an Admin set it on Settings (ADR 0034).</summary>
/// <param name="Id">The code source's ID.</param>
/// <param name="Service">The service whose traces it explains, by the name the service sends.</param>
/// <param name="Provider">Where the repository is kept.</param>
/// <param name="ServerUrl">The provider's own server, or <see langword="null"/> for its cloud.</param>
/// <param name="Repository">
/// The repository as the provider names it: <c>owner/name</c> on GitHub, Bitbucket Cloud, and GitLab (with any
/// groups), <c>PROJECT/name</c> on Bitbucket Data Center, and <c>organization/project/name</c> on Azure DevOps.
/// </param>
/// <param name="Branch">The branch read when a record names no commit.</param>
/// <param name="TracePrefix">The build machine's folder that traces put in front of the repository's paths.</param>
/// <param name="RepositoryFolder">The folder in the repository that the traces' paths start in, often empty.</param>
/// <param name="TokenProtected">The read-only access token, encrypted; <see langword="null"/> for none.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
internal sealed record CodeSource(
    Guid Id,
    string Service,
    CodeProvider Provider,
    Uri? ServerUrl,
    string Repository,
    string Branch,
    string TracePrefix,
    string RepositoryFolder,
    string? TokenProtected,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);
