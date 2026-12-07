namespace Veyra.Core.LogQueries;

/// <summary>What became of a request to pin a property.</summary>
public enum LogPropertyChange
{
    /// <summary>The property was pinned; its indexes are built in the background unless it had them.</summary>
    Added,

    /// <summary>The property is pinned already.</summary>
    Exists,

    /// <summary>As many properties as may ever be indexed are pinned already.</summary>
    Full,
}
