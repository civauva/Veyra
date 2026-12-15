using System.Collections.Concurrent;
using System.Threading.Channels;

namespace Veyra.Mcp.Calls;

/// <summary>
/// Calls as they happen, for Admins watching the AI access monitor live (ADR 0084). Each watcher has a small queue of
/// its own; one that falls behind loses its oldest calls, never slows an agent down.
/// </summary>
internal sealed class AgentCallFeed
{
    private const int _queue = 200;

    private readonly ConcurrentDictionary<Guid, Channel<AgentCall>> _watchers = new();

    /// <summary>Hands a call to everyone watching.</summary>
    /// <param name="call">The call.</param>
    public void Publish(AgentCall call)
    {
        foreach (var watcher in _watchers.Values)
        {
            watcher.Writer.TryWrite(call);
        }
    }

    /// <summary>Watches calls until the caller stops.</summary>
    /// <param name="cancellationToken">Stops watching.</param>
    /// <returns>The calls, as they happen.</returns>
    public async IAsyncEnumerable<AgentCall> WatchAsync(
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken)
    {
        var id = Guid.NewGuid();
        var channel = Channel.CreateBounded<AgentCall>(
            new BoundedChannelOptions(_queue) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });
        _watchers[id] = channel;

        try
        {
            await foreach (var call in channel.Reader.ReadAllAsync(cancellationToken))
            {
                yield return call;
            }
        }
        finally
        {
            _watchers.TryRemove(id, out _);
        }
    }
}
