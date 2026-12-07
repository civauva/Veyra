using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Veyra.Query.Logs;

/// <summary>Turns a refused log query into the <c>422</c> the bar shows with its hints (ADR 0060, section 3).</summary>
internal static class LogRefusals
{
    /// <summary>The problem response of a refusal.</summary>
    /// <param name="controller">The controller answering.</param>
    /// <param name="refusal">Why the query was refused and how to narrow it.</param>
    /// <returns>A <c>422</c> with <c>hints</c>, <c>checkedRecords</c>, <c>limit</c>, and <c>rangeSeconds</c>.</returns>
    public static ObjectResult Problem(ControllerBase controller, LogQueryRefusal refusal)
    {
        ArgumentNullException.ThrowIfNull(controller);
        ArgumentNullException.ThrowIfNull(refusal);

        var details = controller.ProblemDetailsFactory.CreateProblemDetails(
            controller.HttpContext,
            StatusCodes.Status422UnprocessableEntity,
            refusal.Title);
        details.Extensions["hints"] = refusal.Hints;
        details.Extensions["checkedRecords"] = refusal.CheckedRecords;
        details.Extensions["limit"] = refusal.Limit;
        details.Extensions["rangeSeconds"] = refusal.Range is { } range ? (long)range.TotalSeconds : null;

        return new ObjectResult(details) { StatusCode = StatusCodes.Status422UnprocessableEntity };
    }
}
