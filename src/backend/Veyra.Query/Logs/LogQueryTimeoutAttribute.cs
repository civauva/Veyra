using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.Extensions.Logging;
using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>
/// Answers <c>422</c> when a log query with a condition met the safety net of ADR 0060 (section 3) and was stopped,
/// and logs it as a broken budget: the planner's estimate let through a query it should have refused.
/// </summary>
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
internal sealed partial class LogQueryTimeoutAttribute : TypeFilterAttribute
{
    /// <summary>Creates the attribute.</summary>
    public LogQueryTimeoutAttribute()
        : base(typeof(Filter))
    {
    }

    /// <summary>The handler itself, built for each request.</summary>
    /// <param name="problems">Builds the problem answer as every other one is built.</param>
    /// <param name="logger">Records the broken budget.</param>
    private sealed partial class Filter(ProblemDetailsFactory problems, ILogger<LogQueryTimeoutAttribute> logger)
        : IExceptionFilter
    {
        /// <inheritdoc />
        public void OnException(ExceptionContext context)
        {
            if (context.Exception is not LogQueryTimeoutException)
            {
                return;
            }

            LogBrokenBudget(context.HttpContext.Request.Path, LogQueryTimeoutException.Limit.TotalSeconds);

            var details = problems.CreateProblemDetails(
                context.HttpContext,
                StatusCodes.Status422UnprocessableEntity,
                "This query took too long and was stopped. Narrow the range or add a service.");

            context.Result = new ObjectResult(details) { StatusCode = StatusCodes.Status422UnprocessableEntity };
            context.ExceptionHandled = true;
        }

        [LoggerMessage(
            Level = LogLevel.Warning,
            Message = "A log query on {Path} ran over its {Seconds} s limit and was stopped: a broken query budget")]
        private partial void LogBrokenBudget(string path, double seconds);
    }
}
