namespace Veyra.Core.Traces;

/// <summary>What a request called on its way, as its client spans say (VEY-99).</summary>
public enum RouteCallKind
{
    /// <summary>A database statement.</summary>
    Database,

    /// <summary>Another service or host over HTTP.</summary>
    Http,
}
