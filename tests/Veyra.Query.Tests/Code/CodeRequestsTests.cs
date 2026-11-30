using System.Text;
using Veyra.Query.Code;

namespace Veyra.Query.Tests.Code;

/// <summary>Each provider's API is asked for one file's text, with the token as that provider expects it.</summary>
public class CodeRequestsTests
{
    private const string _path = "src/Shop API/Settings.cs";

    [Fact]
    public void ForFile_GitHub_AsksTheContentsApiForTheRawFileWithABearerToken()
    {
        using var request = CodeRequests.ForFile(Source(CodeProvider.GitHub, "shop/api"), "t0k", _path, "main");

        Assert.Equal(
            "https://api.github.com/repos/shop/api/contents/src/Shop%20API/Settings.cs?ref=main",
            request.RequestUri!.AbsoluteUri);
        Assert.Equal("application/vnd.github.raw+json", request.Headers.Accept.Single().MediaType);
        Assert.Equal("Bearer t0k", request.Headers.Authorization!.ToString());
    }

    [Fact]
    public void ForFile_GitHubEnterprise_UsesItsApiPath()
    {
        var source = Source(CodeProvider.GitHub, "shop/api") with { ServerUrl = new Uri("https://git.example.com") };

        using var request = CodeRequests.ForFile(source, null, "a.cs", "main");

        Assert.Equal(
            "https://git.example.com/api/v3/repos/shop/api/contents/a.cs?ref=main",
            request.RequestUri!.AbsoluteUri);
        Assert.Null(request.Headers.Authorization);
    }

    [Fact]
    public void ForFile_GitLab_EscapesTheProjectAndThePathWhole()
    {
        using var request = CodeRequests.ForFile(Source(CodeProvider.GitLab, "shop/api"), "t0k", _path, "main");

        Assert.Equal(
            "https://gitlab.com/api/v4/projects/shop%2Fapi/repository/files/"
            + "src%2FShop%20API%2FSettings.cs/raw?ref=main",
            request.RequestUri!.OriginalString);
        Assert.Equal("t0k", request.Headers.GetValues("PRIVATE-TOKEN").Single());
    }

    [Fact]
    public void ForFile_AzureDevOps_ReadsTheItemAsAStreamWithBasicAuthentication()
    {
        using var request = CodeRequests.ForFile(
            Source(CodeProvider.AzureDevOps, "contoso/Shop/api"),
            "t0k",
            _path,
            "0123456789abcdef0123456789abcdef01234567");

        var uri = request.RequestUri!.AbsoluteUri;
        Assert.StartsWith(
            "https://dev.azure.com/contoso/Shop/_apis/git/repositories/api/items?",
            uri,
            StringComparison.Ordinal);
        Assert.Contains("path=%2Fsrc%2FShop%20API%2FSettings.cs", uri, StringComparison.Ordinal);
        Assert.Contains("versionDescriptor.versionType=commit", uri, StringComparison.Ordinal);
        Assert.Contains("%24format=octetStream", uri, StringComparison.Ordinal);
        Assert.Equal(
            $"Basic {Convert.ToBase64String(Encoding.ASCII.GetBytes(":t0k"))}",
            request.Headers.Authorization!.ToString());
    }

    [Fact]
    public void ForFile_AzureDevOpsBranch_SaysItIsABranch()
    {
        var source = Source(CodeProvider.AzureDevOps, "contoso/Shop/api");

        using var request = CodeRequests.ForFile(source, null, "a.cs", "main");

        Assert.Contains(
            "versionDescriptor.versionType=branch",
            request.RequestUri!.AbsoluteUri,
            StringComparison.Ordinal);
    }

    [Fact]
    public void ForFile_Bitbucket_AsksTheSourceApi()
    {
        using var request = CodeRequests.ForFile(Source(CodeProvider.Bitbucket, "shop/api"), "t0k", _path, "main");

        Assert.Equal(
            "https://api.bitbucket.org/2.0/repositories/shop/api/src/main/src/Shop%20API/Settings.cs",
            request.RequestUri!.AbsoluteUri);
        Assert.Equal("Bearer t0k", request.Headers.Authorization!.ToString());
    }

    [Fact]
    public void ForFile_BitbucketServer_AsksTheRawApiAtTheRevision()
    {
        var source = Source(CodeProvider.Bitbucket, "SHOP/api") with { ServerUrl = new Uri("https://bb.example.com/") };

        using var request = CodeRequests.ForFile(source, null, "a b.cs", "main");

        Assert.Equal(
            "https://bb.example.com/rest/api/1.0/projects/SHOP/repos/api/raw/a%20b.cs?at=main",
            request.RequestUri!.AbsoluteUri);
    }

    private static CodeSource Source(CodeProvider provider, string repository) =>
        new(
            Id: Guid.NewGuid(),
            Service: "shop-api",
            Provider: provider,
            ServerUrl: null,
            Repository: repository,
            Branch: "main",
            TracePrefix: "",
            RepositoryFolder: "",
            TokenProtected: null,
            CreatedAt: DateTimeOffset.UnixEpoch,
            UpdatedAt: DateTimeOffset.UnixEpoch);
}
