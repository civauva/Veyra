using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Api;

/// <summary>Answers a check whose name is taken in its environment with <c>409</c> and the reason.</summary>
[AttributeUsage(AttributeTargets.Class)]
public sealed class UptimeErrorsAttribute : ExceptionFilterAttribute
{
    /// <inheritdoc />
    public override void OnException(ExceptionContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        if (context.Exception is not CheckNameTakenException taken)
        {
            return;
        }

        context.Result = new ObjectResult(new ProblemDetails
        {
            Status = StatusCodes.Status409Conflict,
            Title = taken.Message,
        })
        {
            StatusCode = StatusCodes.Status409Conflict,
        };
        context.ExceptionHandled = true;
    }
}
