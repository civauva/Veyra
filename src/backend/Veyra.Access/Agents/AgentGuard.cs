using Microsoft.AspNetCore.Http;
using Veyra.Core.Security;

namespace Veyra.Access.Agents;

/// <summary>
/// Keeps an AI agent read-only (ADR 0084): a request signed in with an agent key reaches only <c>/mcp</c> and, from
/// there, GET reads of the routes its tools name; source code only when its key allows it. Everything else answers
/// <c>403</c> before any controller runs.
/// </summary>
/// <param name="next">The rest of the pipeline.</param>
internal sealed class AgentGuard(RequestDelegate next)
{
    /// <summary>Lets the request through or refuses it.</summary>
    /// <param name="context">The request.</param>
    /// <returns>A task that ends with the response.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        if (context.User.FindFirst(AgentCalls.KeyClaim) is not null && Refusal(context) is { } refusal)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(
                new { title = refusal, status = StatusCodes.Status403Forbidden },
                context.RequestAborted);

            return;
        }

        await next(context);
    }

    private static string? Refusal(HttpContext context)
    {
        var request = context.Request;

        if (request.Path.StartsWithSegments(AgentCalls.McpPath, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }

        if (!HttpMethods.IsGet(request.Method))
        {
            return "An AI agent reads only; it changes nothing.";
        }

        if (!AgentRoutes.Allows(request.Path.Value ?? string.Empty))
        {
            return "An AI agent reads only what its tools name.";
        }

        if (request.Path.StartsWithSegments(AgentRoutes.Code, StringComparison.OrdinalIgnoreCase)
            && context.User.FindFirst(AgentCalls.SourceCodeClaim) is null)
        {
            return "This agent key may not read source code.";
        }

        return null;
    }
}
