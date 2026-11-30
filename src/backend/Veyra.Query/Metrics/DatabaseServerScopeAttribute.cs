using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Veyra.Core.Security;

namespace Veyra.Query.Metrics;

/// <summary>
/// Answers <c>404</c>, as for a server Veyra does not know, to a request for a database server's page outside the
/// person's environments (ADR 0047). Put on the controllers and actions whose route holds <c>{engine}</c> and
/// <c>{server}</c>.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
internal sealed class DatabaseServerScopeAttribute : TypeFilterAttribute
{
    /// <summary>Creates the attribute.</summary>
    public DatabaseServerScopeAttribute()
        : base(typeof(Filter))
    {
    }

    /// <summary>The check itself, built for each request with the person's access.</summary>
    /// <param name="access">The person's access.</param>
    /// <param name="servers">Decides whether they see a server.</param>
    private sealed class Filter(ICallerAccess access, DatabaseServerScope servers) : IAsyncActionFilter
    {
        /// <inheritdoc />
        public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
        {
            var scope = access.Current.Scope;
            var engine = context.RouteData.Values["engine"] as string;
            var server = context.RouteData.Values["server"] as string;

            if (scope.IsLimited
                && (engine is null
                    || server is null
                    || !await servers.SeesAsync(scope, engine, server, context.HttpContext.RequestAborted)))
            {
                context.Result = new NotFoundResult();

                return;
            }

            await next();
        }
    }
}
