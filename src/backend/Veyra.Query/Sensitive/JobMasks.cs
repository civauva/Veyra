using Veyra.Core.Jobs;
using Veyra.Core.Security;
using Veyra.Query.Jobs;
using Veyra.Query.Jobs.Api;

namespace Veyra.Query.Sensitive;

/// <summary>
/// Masks a job's runs for a person whose teams hide log message bodies (ADR 0047): what a run or a step said about how
/// it ended is a message body. A SQL Agent job's messages quote the statements it ran, so they are SQL text too.
/// </summary>
internal static class JobMasks
{
    /// <summary>A job's screen as the person may see it.</summary>
    /// <param name="detail">The screen as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The screen, masked.</returns>
    public static JobDetailResponse Hide(JobDetailResponse detail, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(detail);
        ArgumentNullException.ThrowIfNull(access);

        var agent = detail.Job.Source == JobText.Source(JobSource.SqlAgent);
        var shown = access.ShowLogBodies && (!agent || access.ShowSqlText);

        if (shown)
        {
            return detail;
        }

        return detail with
        {
            Runs =
            [
                .. detail.Runs.Select(run => run with
                {
                    Message = SensitiveData.Text(run.Message, false),
                    Steps =
                    [
                        .. run.Steps.Select(step => step with { Message = SensitiveData.Text(step.Message, false) }),
                    ],
                }),
            ],
        };
    }
}
