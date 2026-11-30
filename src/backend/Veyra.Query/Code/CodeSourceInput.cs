namespace Veyra.Query.Code;

/// <summary>A code source as the Settings screen sends it, to add one or to change one (ADR 0034).</summary>
/// <param name="Service">The service, by the name it sends.</param>
/// <param name="Provider">Where the repository is kept.</param>
/// <param name="ServerUrl">
/// The provider's own server, such as <c>https://git.example.com</c>; empty for its cloud.
/// </param>
/// <param name="Repository">The repository as the provider names it, such as <c>shop/api</c>.</param>
/// <param name="Branch">The branch read when a record names no commit.</param>
/// <param name="TracePrefix">The build machine's folder in front of the repository's paths in traces, or empty.</param>
/// <param name="RepositoryFolder">The folder in the repository the traces' paths start in, or empty.</param>
/// <param name="Token">
/// A read-only access token. <see langword="null"/> keeps the stored one when changing a code source; an empty text
/// removes it.
/// </param>
public sealed record CodeSourceInput(
    string Service,
    CodeProvider Provider,
    string? ServerUrl,
    string Repository,
    string Branch,
    string? TracePrefix,
    string? RepositoryFolder,
    string? Token)
{
    /// <summary>Keeps the token out of logs and debugger views, which print records by their members.</summary>
    /// <returns>The service and its repository.</returns>
    public override string ToString() => $"CodeSourceInput {{ Service = {Service}, Repository = {Repository} }}";
}
