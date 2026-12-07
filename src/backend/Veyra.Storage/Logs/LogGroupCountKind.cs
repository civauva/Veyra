namespace Veyra.Storage.Logs;

/// <summary>Which counts answer a grouping (ADR 0060, section 8).</summary>
internal enum LogGroupCountKind
{
    /// <summary>None: it is read from the lines.</summary>
    None,

    /// <summary>The log counts, by service, environment, and level (ADR 0015).</summary>
    Columns,

    /// <summary>The group counts, by a host or a chosen property and the columns.</summary>
    Values,

    /// <summary>The hourly sketches of a chosen number, by the columns.</summary>
    Numbers,
}
