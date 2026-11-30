using Microsoft.Extensions.Options;
using Veyra.Core.Flow;

namespace Veyra.Storage.Flow;

/// <summary>Without a database there are no sizes to read; the Data flow screen shows them as unknown.</summary>
/// <param name="options">The storage settings, for the traces' retention.</param>
internal sealed class UnconfiguredStorageSizes(IOptionsMonitor<StorageOptions> options) : IStorageSizes
{
    /// <inheritdoc/>
    public Task<StorageSizes> GetAsync(CancellationToken cancellationToken) =>
        Task.FromResult(new StorageSizes(null, null, null, options.CurrentValue.TraceRetentionDays));
}
