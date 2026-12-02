namespace Veyra.Core.Traces;

/// <summary>The column the trace list is ordered by (VEY-165), one for each column of the list.</summary>
public enum TraceSortKey
{
    /// <summary>When the root span started, then its span ID.</summary>
    Start = 0,

    /// <summary>How long the trace took, then its trace ID and root span ID.</summary>
    Duration = 1,

    /// <summary>
    /// Failed or not, then how long it took, then its trace ID and root span ID: failed, slow, and OK traces in turn,
    /// because slow means at least as slow as the window's 95th percentile (ADR 0029).
    /// </summary>
    Status = 2,

    /// <summary>The root span's name, then when it started and its span ID.</summary>
    Name = 3,

    /// <summary>The service the root span came from, then when it started and its span ID.</summary>
    Service = 4,

    /// <summary>
    /// How many spans the trace has, then when it started and its span ID; among the newest traces of the window only
    /// (see <see cref="TraceSort.ReadsNewest"/>).
    /// </summary>
    Spans = 5,
}
