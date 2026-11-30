namespace Veyra.Query.Code;

/// <summary>A code source or a request for code breaks a rule; the message says which, for the person.</summary>
public sealed class CodeValidationException : Exception
{
    /// <summary>Creates the exception.</summary>
    public CodeValidationException()
    {
    }

    /// <summary>Creates the exception with a message for the person.</summary>
    /// <param name="message">What is wrong, in plain words.</param>
    public CodeValidationException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with a message and its cause.</summary>
    /// <param name="message">What is wrong, in plain words.</param>
    /// <param name="innerException">The cause.</param>
    public CodeValidationException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
