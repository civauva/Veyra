namespace Veyra.Alerting;

/// <summary>
/// Raised at the end of a rule run in which one rule or more failed, after every other rule ran. It fails the run, so
/// the Data flow screen reports it (ADR 0045), without one broken rule holding the others back.
/// </summary>
public sealed class AlertRulesFailedException : Exception
{
    /// <summary>Creates the exception for the rules that failed.</summary>
    /// <param name="rules">The names of the rules that failed, in the order they ran.</param>
    /// <param name="first">The first rule's failure, kept as the inner exception.</param>
    public AlertRulesFailedException(IReadOnlyList<string> rules, Exception first)
        : base($"Alert rules failed: {string.Join(", ", rules)}.", first)
    {
        Rules = rules;
    }

    /// <summary>Creates the exception without its rules, which are then unknown.</summary>
    public AlertRulesFailedException()
    {
        Rules = [];
    }

    /// <summary>Creates the exception with a message only; the rules are then unknown.</summary>
    /// <param name="message">The message.</param>
    public AlertRulesFailedException(string message)
        : base(message)
    {
        Rules = [];
    }

    /// <summary>Creates the exception with a message and its cause; the rules are then unknown.</summary>
    /// <param name="message">The message.</param>
    /// <param name="innerException">The cause.</param>
    public AlertRulesFailedException(string message, Exception innerException)
        : base(message, innerException)
    {
        Rules = [];
    }

    /// <summary>The names of the rules that failed, in the order they ran.</summary>
    public IReadOnlyList<string> Rules { get; }
}
