using Veyra.Core.Security;
using Veyra.Query.Incidents.Api;

namespace Veyra.Query.Sensitive;

/// <summary>
/// Masks an incident's or an alert's context for a person whose teams hide sensitive data (ADR 0047): its records, the
/// exception behind it, the messages on its timeline, and the details of the path that failed.
/// </summary>
internal static class IncidentMasks
{
    /// <summary>An incident's context as the person may see it.</summary>
    /// <param name="context">The context as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The context, masked.</returns>
    public static IncidentContextResponse Hide(IncidentContextResponse context, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(access);

        return context with
        {
            ExecutionPath = Hide(context.ExecutionPath, access),
            Exception = Hide(context.Exception, access),
            Timeline = [.. context.Timeline.Select(signal => Hide(signal, access))],
            Logs = Hide(context.Logs, access),
        };
    }

    /// <summary>An alert's context as the person may see it.</summary>
    /// <param name="context">The context as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The context, masked.</returns>
    public static AlertContextResponse Hide(AlertContextResponse context, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(access);

        return context with { Logs = Hide(context.Logs, access) };
    }

    private static IncidentLogsResponse Hide(IncidentLogsResponse logs, CallerAccess access) =>
        logs with { Items = [.. logs.Items.Select(entry => LogMasks.Hide(entry, access))] };

    // A step's detail is its span's status message or its job step's message: a message body. A SQL Agent job's
    // messages quote the statements it ran, so they are SQL text too.
    private static ExecutionPathResponse? Hide(ExecutionPathResponse? path, CallerAccess access)
    {
        if (path is null)
        {
            return null;
        }

        var agent = path.Source == "job" && path.TraceId is null;
        var shown = access.ShowLogBodies && (!agent || access.ShowSqlText);

        return shown
            ? path
            : path with
            {
                Steps = [.. path.Steps.Select(step => step with { Detail = SensitiveData.Text(step.Detail, false) })],
            };
    }

    // The message is an exception message or the most frequent error message, both message bodies; the stack trace is
    // a request detail, as the exception.stacktrace it is read from.
    private static ObservedExceptionResponse? Hide(ObservedExceptionResponse? exception, CallerAccess access) =>
        exception is null
            ? null
            : exception with
            {
                Message = SensitiveData.Text(exception.Message, access.ShowLogBodies),
                StackTrace = SensitiveData.Text(exception.StackTrace, access.ShowRequestDetails),
            };

    // The first error's detail is its record's body; a failed SQL Agent job's is its message, which quotes SQL. The
    // other moments are Veyra's own words.
    private static IncidentSignalResponse Hide(IncidentSignalResponse signal, CallerAccess access) => signal.Kind switch
    {
        "first-error" => signal with { Detail = SensitiveData.Text(signal.Detail, access.ShowLogBodies) },
        "job-failed" => signal with
        {
            Detail = SensitiveData.Text(signal.Detail, access.ShowLogBodies && access.ShowSqlText),
        },
        _ => signal,
    };
}
