using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Answers <c>404</c> to a request that names an environment the person does not see (ADR 0047), before any module
/// reads, so nobody learns that it exists. Runs for every action: those with a parameter named <c>environment</c>, or
/// an argument that is <see cref="IRequestedEnvironments"/>, are checked; the action itself then narrows its read with
/// <see cref="ReadScope.Narrow(IEnumerable{string})"/>.
/// </summary>
/// <param name="access">The person's access.</param>
internal sealed class EnvironmentScopeFilter(ICallerAccess access) : IActionFilter
{
    /// <summary>The name of the parameter that names environments, in every module's endpoints.</summary>
    public const string Parameter = "environment";

    /// <inheritdoc />
    public void OnActionExecuting(ActionExecutingContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        var scope = access.Current.Scope;

        if (!scope.IsLimited || !TryReadRequested(context, out var requested) || scope.Allows(requested))
        {
            return;
        }

        var problems = context.HttpContext.RequestServices.GetService(typeof(ProblemDetailsFactory))
            as ProblemDetailsFactory;
        var details = problems?.CreateProblemDetails(context.HttpContext, StatusCodes.Status404NotFound, "Not found.")
            ?? new ProblemDetails { Status = StatusCodes.Status404NotFound, Title = "Not found." };

        context.Result = new ObjectResult(details) { StatusCode = StatusCodes.Status404NotFound };
    }

    /// <inheritdoc />
    public void OnActionExecuted(ActionExecutedContext context)
    {
        // The check is done before the action; its answer is already its own.
    }

    /// <summary>Reads the environments a request names, when its action takes any.</summary>
    /// <param name="context">The action about to run.</param>
    /// <param name="requested">The environments named; empty when the action takes them but none was given.</param>
    /// <returns>Whether the action takes environments at all.</returns>
    internal static bool TryReadRequested(ActionExecutingContext context, out List<string> requested)
    {
        requested = [];
        var takes = false;

        foreach (var parameter in context.ActionDescriptor.Parameters)
        {
            var named = string.Equals(parameter.Name, Parameter, StringComparison.OrdinalIgnoreCase)
                && (parameter.ParameterType == typeof(string) || parameter.ParameterType == typeof(string[]));

            if (named || typeof(IRequestedEnvironments).IsAssignableFrom(parameter.ParameterType))
            {
                takes = true;
            }

            if (!context.ActionArguments.TryGetValue(parameter.Name, out var value))
            {
                continue;
            }

            switch (value)
            {
                case string one when named:
                    requested.Add(one);
                    break;
                case string[] several when named:
                    requested.AddRange(several);
                    break;
                case IRequestedEnvironments request:
                    requested.AddRange(request.RequestedEnvironments ?? []);
                    break;
            }
        }

        return takes;
    }
}
