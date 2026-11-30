using System.Net;

namespace Veyra.Query.Tests.Code;

/// <summary>
/// Stands in for a provider's API: records each request and answers with <see cref="Answer"/>. It is the client
/// factory too, so the code reader can be given it directly.
/// </summary>
internal sealed class FakeCodeHost : HttpMessageHandler, IHttpClientFactory
{
    /// <summary>The requests received, in order.</summary>
    public List<HttpRequestMessage> Received { get; } = [];

    /// <summary>Answers a request; by default 200 with <see cref="File"/>.</summary>
    public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> Answer { get; set; }

    /// <summary>The file's text the default answer returns.</summary>
    public string File { get; set; } = "";

    /// <summary>Creates the host, answering every request with <see cref="File"/>.</summary>
    public FakeCodeHost()
    {
        Answer = (_, _) => Task.FromResult(
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(File) });
    }

    /// <inheritdoc />
    public HttpClient CreateClient(string name)
    {
        Assert.Equal("Veyra.Code", name);

        return new HttpClient(this, disposeHandler: false);
    }

    /// <inheritdoc />
    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        Received.Add(request);

        return Answer(request, cancellationToken);
    }
}
