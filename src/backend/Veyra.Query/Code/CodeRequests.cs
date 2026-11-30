using System.Net.Http.Headers;
using System.Text;

namespace Veyra.Query.Code;

/// <summary>
/// Builds the request that reads one file's text from a provider's API (ADR 0034). Every part that comes from a code
/// source or a trace is escaped, so a path can only name a file of the configured repository.
/// </summary>
internal static class CodeRequests
{
    private static readonly Uri _gitHub = new("https://api.github.com/");

    private static readonly Uri _gitLab = new("https://gitlab.com/");

    private static readonly Uri _azureDevOps = new("https://dev.azure.com/");

    private static readonly Uri _bitbucket = new("https://api.bitbucket.org/");

    /// <summary>The request for a file's text at a revision.</summary>
    /// <param name="source">The code source.</param>
    /// <param name="token">Its access token, decrypted, or <see langword="null"/> for a public repository.</param>
    /// <param name="path">The path in the repository, from <see cref="CodePaths.InRepository"/>.</param>
    /// <param name="revision">A commit or a branch.</param>
    /// <returns>The request; the caller sends and disposes it.</returns>
    public static HttpRequestMessage ForFile(CodeSource source, string? token, string path, string revision)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(path);
        ArgumentNullException.ThrowIfNull(revision);

        var request = source.Provider switch
        {
            CodeProvider.GitHub => GitHub(source, path, revision),
            CodeProvider.GitLab => GitLab(source, path, revision),
            CodeProvider.AzureDevOps => AzureDevOps(source, path, revision),
            CodeProvider.Bitbucket => Bitbucket(source, path, revision),
            _ => throw new ArgumentOutOfRangeException(nameof(source), source.Provider, "Not a code provider."),
        };

        if (!string.IsNullOrEmpty(token))
        {
            Authorize(request, source.Provider, token);
        }

        request.Headers.UserAgent.Add(new ProductInfoHeaderValue("Veyra", "1"));

        return request;
    }

    /// <summary>Whether a revision is a commit hash rather than a branch.</summary>
    /// <param name="revision">The revision.</param>
    /// <returns><see langword="true"/> for 7 to 64 hexadecimal digits.</returns>
    public static bool IsCommit(string revision) =>
        revision.Length is >= 7 and <= 64 && revision.All(Uri.IsHexDigit);

    private static HttpRequestMessage GitHub(CodeSource source, string path, string revision)
    {
        var api = source.ServerUrl is { } server ? new Uri(Folder(server), "api/v3/") : _gitHub;
        var request = Get(api, $"repos/{Steps(source.Repository)}/contents/{Steps(path)}?ref={Escape(revision)}");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github.raw+json"));

        return request;
    }

    private static HttpRequestMessage GitLab(CodeSource source, string path, string revision) =>
        Get(
            Folder(source.ServerUrl ?? _gitLab),
            $"api/v4/projects/{Escape(source.Repository)}/repository/files/{Escape(path)}/raw?ref={Escape(revision)}");

    private static HttpRequestMessage AzureDevOps(CodeSource source, string path, string revision)
    {
        var parts = source.Repository.Split('/');

        if (parts.Length != 3)
        {
            throw new CodeValidationException(
                "An Azure DevOps repository is named organization/project/repository.");
        }

        var kind = IsCommit(revision) ? "commit" : "branch";

        return Get(
            Folder(source.ServerUrl ?? _azureDevOps),
            $"{Escape(parts[0])}/{Escape(parts[1])}/_apis/git/repositories/{Escape(parts[2])}/items"
            + $"?path={Escape("/" + path)}&versionDescriptor.version={Escape(revision)}"
            + $"&versionDescriptor.versionType={kind}&{Escape("$format")}=octetStream&api-version=7.1");
    }

    private static HttpRequestMessage Bitbucket(CodeSource source, string path, string revision)
    {
        if (source.ServerUrl is { } server)
        {
            var parts = source.Repository.Split('/');

            if (parts.Length != 2)
            {
                throw new CodeValidationException("A Bitbucket Data Center repository is named PROJECT/repository.");
            }

            return Get(
                Folder(server),
                $"rest/api/1.0/projects/{Escape(parts[0])}/repos/{Escape(parts[1])}/raw/{Steps(path)}"
                + $"?at={Escape(revision)}");
        }

        return Get(_bitbucket, $"2.0/repositories/{Steps(source.Repository)}/src/{Escape(revision)}/{Steps(path)}");
    }

    private static void Authorize(HttpRequestMessage request, CodeProvider provider, string token)
    {
        switch (provider)
        {
            case CodeProvider.GitLab:
                request.Headers.Add("PRIVATE-TOKEN", token);
                break;
            case CodeProvider.AzureDevOps:
                // A personal access token goes as the password of Basic authentication, with no user name.
                request.Headers.Authorization = new AuthenticationHeaderValue(
                    "Basic",
                    Convert.ToBase64String(Encoding.ASCII.GetBytes(":" + token)));
                break;
            default:
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                break;
        }
    }

    private static HttpRequestMessage Get(Uri root, string relative) =>
        new(HttpMethod.Get, new Uri(root, relative));

    /// <summary>A server address that ends in a slash, so relative paths go below it instead of beside it.</summary>
    private static Uri Folder(Uri server) =>
        server.AbsoluteUri.EndsWith('/') ? server : new Uri(server.AbsoluteUri + "/");

    /// <summary>A path with each step escaped and the slashes between them kept.</summary>
    private static string Steps(string path) => string.Join('/', path.Split('/').Select(Escape));

    private static string Escape(string value) => Uri.EscapeDataString(value);
}
