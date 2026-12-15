using Microsoft.AspNetCore.Builder;
using Veyra.Access.Teams;

namespace Veyra.Access;

/// <summary>Adds the Access module's parts of the request pipeline.</summary>
public static class AccessApplicationBuilderExtensions
{
    /// <summary>
    /// Keeps View as previews read-only (ADR 0047). Goes after authentication, which marks a request as part of a
    /// preview, and before anything that changes state.
    /// </summary>
    /// <param name="app">The application.</param>
    /// <returns>The application.</returns>
    public static IApplicationBuilder UseVeyraAccessPreview(this IApplicationBuilder app) =>
        app.UseMiddleware<PreviewGuard>().UseMiddleware<Agents.AgentGuard>();
}
