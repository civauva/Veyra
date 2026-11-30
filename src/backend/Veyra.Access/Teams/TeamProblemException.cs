namespace Veyra.Access.Teams;

/// <summary>A team change that breaks a rule (ADR 0047); the API answers it as 400 with the message as the title.</summary>
internal sealed class TeamProblemException : Exception
{
    /// <summary>Creates the exception.</summary>
    public TeamProblemException()
    {
    }

    /// <summary>Creates the exception with what is wrong.</summary>
    /// <param name="message">What is wrong, in words for the screen.</param>
    public TeamProblemException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with what is wrong and its cause.</summary>
    /// <param name="message">What is wrong.</param>
    /// <param name="innerException">The cause.</param>
    public TeamProblemException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
