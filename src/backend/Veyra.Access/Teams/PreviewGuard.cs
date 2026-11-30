using Microsoft.AspNetCore.Http;

namespace Veyra.Access.Teams;

/// <summary>
/// Keeps a View as preview read-only (ADR 0047): while an Admin views as someone, any request that would change
/// something is refused, except ending the preview and signing out.
/// </summary>
/// <param name="next">The rest of the pipeline.</param>
internal sealed class PreviewGuard(RequestDelegate next)
{
    /// <summary>Refuses a change during a preview, or passes the request on.</summary>
    /// <param name="context">The request.</param>
    /// <returns>A task that completes when the request is answered.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        if (HttpCallerAccess.Preview(context) is not null && !Allowed(context.Request))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(
                new
                {
                    title = "View as is a read-only preview. End it to change anything.",
                    status = StatusCodes.Status403Forbidden,
                },
                context.RequestAborted);

            return;
        }

        await next(context);
    }

    private static bool Allowed(HttpRequest request) =>
        HttpMethods.IsGet(request.Method)
        || HttpMethods.IsHead(request.Method)
        || HttpMethods.IsOptions(request.Method)
        || (HttpMethods.IsDelete(request.Method)
            && (request.Path.Equals("/api/v1/session/view-as", StringComparison.OrdinalIgnoreCase)
                || request.Path.Equals("/api/v1/session", StringComparison.OrdinalIgnoreCase)));
}
