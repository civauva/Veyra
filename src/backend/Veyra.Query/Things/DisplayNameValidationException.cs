namespace Veyra.Query.Things;

/// <summary>A display name breaks a rule; the message says which, for the person.</summary>
public sealed class DisplayNameValidationException : Exception
{
    /// <summary>Creates the exception.</summary>
    public DisplayNameValidationException()
    {
    }

    /// <summary>Creates the exception with a message for the person.</summary>
    /// <param name="message">What is wrong, in plain words.</param>
    public DisplayNameValidationException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with a message and its cause.</summary>
    /// <param name="message">What is wrong, in plain words.</param>
    /// <param name="innerException">The cause.</param>
    public DisplayNameValidationException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
