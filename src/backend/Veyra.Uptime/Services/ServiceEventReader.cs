using System.Text;
using Veyra.Core.Uptime;

namespace Veyra.Uptime.Services;

/// <summary>
/// Reads the Service Control Manager events agents send (ADR 0049). The agent's services pipeline puts the event's ID
/// and the parts of its data into attributes; this reads which service they name and what it did.
/// </summary>
/// <remarks>
/// Event 7036's binary part is the service's key name and its state's number, such as <c>Spooler/4</c>, in UTF-16. It
/// reads the same in every language Windows runs in, while the words in <c>param2</c> are translated, so the binary
/// part decides and the English words are only a fallback.
/// </remarks>
internal static class ServiceEventReader
{
    /// <summary>The attribute holding the event's ID.</summary>
    public const string EventId = "windows.event.id";

    /// <summary>The attribute holding the event's first data value: the service's display name.</summary>
    public const string Param1 = "windows.service.param1";

    /// <summary>The attribute holding 7036's second data value: the state, in the host's language.</summary>
    public const string Param2 = "windows.service.param2";

    /// <summary>The attribute holding the event's binary part, as hexadecimal digits.</summary>
    public const string Binary = "windows.service.binary";

    // The numbers of SERVICE_STATUS.dwCurrentState that end a change; the pending states do not.
    private const string _stopped = "1";

    private const string _running = "4";

    /// <summary>Reads one event.</summary>
    /// <param name="report">The event as the agent sent it.</param>
    /// <param name="read">The service, the host, and what it did, when the event is a change of a service.</param>
    /// <returns>Whether it is: a 7036 to running or stopped, or a 7031 or 7034, from a named host.</returns>
    public static bool TryRead(ServiceEventReport report, out ServiceEvent read)
    {
        ArgumentNullException.ThrowIfNull(report);

        read = null!;

        if (string.IsNullOrWhiteSpace(report.HostName)
            || !report.Attributes.TryGetValue(EventId, out var id))
        {
            return false;
        }

        var display = Value(report, Param1);
        var (key, state) = Decode(Value(report, Binary));
        ServiceChange change;

        switch (id)
        {
            case "7036":
                state ??= EnglishState(Value(report, Param2));

                if (state == _running)
                {
                    change = ServiceChange.Running;
                }
                else if (state == _stopped)
                {
                    change = ServiceChange.Stopped;
                }
                else
                {
                    return false;
                }

                break;

            case "7031" or "7034":
                change = ServiceChange.Crashed;
                break;

            default:
                return false;
        }

        if (key is null && display is null)
        {
            return false;
        }

        read = new ServiceEvent(report.HostName.Trim().ToLowerInvariant(), key, display, change, report.At);

        return true;
    }

    private static string? Value(ServiceEventReport report, string name) =>
        report.Attributes.TryGetValue(name, out var value) && !string.IsNullOrWhiteSpace(value) ? value.Trim() : null;

    /// <summary>
    /// Decodes the binary part: the key name, and after a slash the state's number when there is one.
    /// </summary>
    private static (string? Key, string? State) Decode(string? hex)
    {
        if (hex is null || hex.Length % 4 != 0)
        {
            return (null, null);
        }

        string text;

        try
        {
            text = Encoding.Unicode.GetString(Convert.FromHexString(hex)).TrimEnd('\0');
        }
        catch (FormatException)
        {
            return (null, null);
        }

        var slash = text.LastIndexOf('/');

        return slash < 0
            ? (text.Length > 0 ? text : null, null)
            : (slash > 0 ? text[..slash] : null, text[(slash + 1)..]);
    }

    private static string? EnglishState(string? words) => words?.ToLowerInvariant() switch
    {
        "running" => _running,
        "stopped" => _stopped,
        _ => null,
    };
}
