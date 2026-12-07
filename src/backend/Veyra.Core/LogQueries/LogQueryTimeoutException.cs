namespace Veyra.Core.LogQueries;

/// <summary>
/// A log query with a condition ran longer than the safety net allows (ADR 0060, section 3), which means the planner's
/// estimate was wrong. The query was stopped, so it held no connection.
/// </summary>
public sealed class LogQueryTimeoutException : Exception
{
    /// <summary>Creates the exception with the standard message.</summary>
    public LogQueryTimeoutException()
        : base("The log query ran longer than its time limit and was stopped.")
    {
    }

    /// <summary>Creates the exception with a message.</summary>
    /// <param name="message">What happened.</param>
    public LogQueryTimeoutException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with a message and the database's error.</summary>
    /// <param name="message">What happened.</param>
    /// <param name="innerException">The database's error.</param>
    public LogQueryTimeoutException(string message, Exception innerException)
        : base(message, innerException)
    {
    }

    /// <summary>
    /// The time limit of a query with a condition: well over every budget, so only a wrong estimate meets it.
    /// </summary>
    public static TimeSpan Limit { get; } = TimeSpan.FromSeconds(2);
}
