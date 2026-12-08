namespace Veyra.Access.Keys;

/// <summary>
/// What became of a request to delete an ingestion key permanently.
/// </summary>
internal enum IngestionKeyDeletion
{
    /// <summary>The key was revoked or expired, and is gone for good.</summary>
    Deleted,

    /// <summary>No key has this ID.</summary>
    NotFound,

    /// <summary>
    /// The key still works, so it was kept. Deleting a working key would cut senders off without the revocation
    /// they were meant to see first, so an Admin revokes it before deleting it.
    /// </summary>
    StillActive,
}
