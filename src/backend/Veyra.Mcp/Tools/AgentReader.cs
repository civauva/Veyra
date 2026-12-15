using System.Diagnostics;
using System.Net;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Veyra.Core.Security;
using Veyra.Mcp.Answers;
using Veyra.Mcp.Calls;

namespace Veyra.Mcp.Tools;

/// <summary>
/// Makes one tool's read of Veyra's REST API as the AI agent (ADR 0084): the agent's own key and the running process's
/// secret, so the API checks areas, scope, and sensitive data exactly as for a person; then fences, masks, and caps the
/// answer, and records the call.
/// </summary>
/// <param name="http">The agent's request to <c>/mcp</c>.</param>
/// <param name="clients">The client for Veyra's own API.</param>
/// <param name="calls">The secret of the running process.</param>
/// <param name="recorder">Where calls are recorded.</param>
/// <param name="clock">The time.</param>
internal sealed class AgentReader(
    IHttpContextAccessor http,
    IHttpClientFactory clients,
    AgentCalls calls,
    AgentCallRecorder recorder,
    TimeProvider clock)
{
    /// <summary>The name of the HTTP client that reads Veyra's own API.</summary>
    public const string Client = "veyra-mcp-api";

    /// <summary>Reads one route for a tool and answers the agent.</summary>
    /// <param name="tool">The tool.</param>
    /// <param name="arguments">The arguments the agent gave, for the record.</param>
    /// <param name="routeOf">Builds the path and query to read from the arguments; throws when one is wrong.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The text the agent reads.</returns>
    public async Task<string> ReadAsync(
        string tool,
        IReadOnlyDictionary<string, object?> arguments,
        Func<DateTimeOffset, string> routeOf,
        CancellationToken cancellationToken)
    {
        var context = http.HttpContext ?? throw new InvalidOperationException("A tool runs only inside an MCP request.");
        var started = Stopwatch.GetTimestamp();
        var (answer, status) = await AnswerAsync(context, tool, routeOf, cancellationToken);

        await recorder.RecordAsync(
            new AgentCall(
                Guid.CreateVersion7(),
                clock.GetUtcNow(),
                Guid.TryParse(context.User.FindFirstValue(AgentCalls.KeyClaim), out var key) ? key : Guid.Empty,
                context.User.FindFirstValue(ClaimTypes.Name) ?? "unknown",
                tool,
                JsonSerializer.Serialize(arguments),
                status is >= 200 and < 300 ? "answered" : status >= 500 ? "failed" : "refused",
                status,
                answer.Rows,
                answer.Text.Length,
                answer.Masked,
                answer.Truncated,
                (int)Stopwatch.GetElapsedTime(started).TotalMilliseconds,
                answer.Text),
            cancellationToken);

        return answer.Text;
    }

    private async Task<(EnvelopedAnswer Answer, int Status)> AnswerAsync(
        HttpContext context,
        string tool,
        Func<DateTimeOffset, string> routeOf,
        CancellationToken cancellationToken)
    {
        string route;

        try
        {
            route = routeOf(clock.GetUtcNow());
        }
        catch (ToolArgumentException exception)
        {
            return (Envelope.Refusal(tool, exception.Message), 400);
        }

        // A tool only builds routes the list names; this guards against a value that bent its path.
        return AgentRoutes.Allows(route.Split('?', 2)[0])
            ? await ReadRouteAsync(context, tool, route, cancellationToken)
            : (Envelope.Refusal(tool, "That read is not one an agent may make."), 403);
    }

    private async Task<(EnvelopedAnswer Answer, int Status)> ReadRouteAsync(
        HttpContext context,
        string tool,
        string route,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, route);
        request.Headers.TryAddWithoutValidation("Authorization", context.Request.Headers.Authorization.ToString());
        request.Headers.TryAddWithoutValidation(AgentCalls.Header, calls.Secret);

        using var client = clients.CreateClient(Client);
        using var response = await client.SendAsync(request, cancellationToken);
        var status = (int)response.StatusCode;

        if (!response.IsSuccessStatusCode)
        {
            return (Envelope.Refusal(tool, Refusal(response.StatusCode)), status);
        }

        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        JsonNode? data;

        try
        {
            data = string.IsNullOrWhiteSpace(body) ? null : JsonNode.Parse(body);
        }
        catch (JsonException)
        {
            data = JsonValue.Create(body);
        }

        return (Envelope.Wrap(tool, data), status);
    }

    // Words safe to tell the agent: they never echo what the API said, which could name what it may not see.
    private static string Refusal(HttpStatusCode status) => status switch
    {
        HttpStatusCode.BadRequest => "Veyra could not read that: check the arguments, such as the query or the range.",
        HttpStatusCode.Unauthorized => "The agent key was refused.",
        HttpStatusCode.Forbidden => "The agent's team may not read this.",
        HttpStatusCode.NotFound => "Nothing found, or it is outside what the agent's team sees.",
        HttpStatusCode.TooManyRequests => "Too many reads; wait a minute.",
        _ => "Veyra could not answer just now.",
    };
}
