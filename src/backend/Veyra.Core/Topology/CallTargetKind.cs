namespace Veyra.Core.Topology;

/// <summary>What a counted call went to (VEY-125, ADR 0043).</summary>
public enum CallTargetKind
{
    /// <summary>Requests the service itself received, from its server and consumer spans.</summary>
    Inbound = 0,

    /// <summary>Another service, named by <c>peer.service</c>.</summary>
    Service = 1,

    /// <summary>A database: its system and server.</summary>
    Database = 2,

    /// <summary>A messaging destination: a queue or topic.</summary>
    Messaging = 3,

    /// <summary>An HTTP host, by <c>server.address</c> or the URL's host.</summary>
    Http = 4,
}
