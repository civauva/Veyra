namespace Veyra.Mcp.Tests;

/// <summary>A tool reads Veyra's API on the loopback interface, at the port the server listens on (ADR 0084).</summary>
public sealed class McpLoopbackTests
{
    [Theory]
    [InlineData("http://+:8080", "http://127.0.0.1:8080/")]
    [InlineData("http://0.0.0.0:8080", "http://127.0.0.1:8080/")]
    [InlineData("http://[::]:5000", "http://127.0.0.1:5000/")]
    [InlineData("https://*:8443/", "https://127.0.0.1:8443/")]
    [InlineData("http://localhost:5212", "http://127.0.0.1:5212/")]
    public void Loopback_ListeningAddress_IsTheSamePortOnLoopback(string address, string expected) =>
        Assert.Equal(new Uri(expected), McpLoopback.Loopback(address));
}
