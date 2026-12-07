using Veyra.Core.Security;
using Veyra.Query.Logs;

namespace Veyra.Query.Sensitive;

/// <summary>
/// Masks a log record for a person whose teams hide log message bodies or request details (ADR 0047). Every answer
/// with records goes through it: a page, the export, the live stream, and an incident's or alert's context.
/// </summary>
internal static class LogMasks
{
    /// <summary>The record as the person may see it.</summary>
    /// <param name="entry">The record as stored.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The same record when nothing is hidden; otherwise a copy with the hidden parts masked.</returns>
    public static LogEntryResponse Hide(LogEntryResponse entry, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(entry);
        ArgumentNullException.ThrowIfNull(access);

        if (access.ShowLogBodies && access.ShowRequestDetails && access.ShowSqlText)
        {
            return entry;
        }

        return entry with
        {
            Body = SensitiveData.Text(entry.Body, access.ShowLogBodies),
            Attributes = TraceMasks.Details(entry.Attributes, access),
            ResourceAttributes = TraceMasks.Details(entry.ResourceAttributes, access),
            AttributesHidden = !access.ShowRequestDetails,
            Template = access.ShowLogBodies ? entry.Template : null,
        };
    }
}
