namespace Veyra.Query.Code;

/// <summary>Another code source already explains the service.</summary>
public sealed class CodeConflictException : Exception
{
    /// <summary>Creates the exception.</summary>
    public CodeConflictException()
    {
    }

    /// <summary>Creates the exception with a message for the person.</summary>
    /// <param name="message">What clashes, in plain words.</param>
    public CodeConflictException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with a message and its cause.</summary>
    /// <param name="message">What clashes, in plain words.</param>
    /// <param name="innerException">The cause.</param>
    public CodeConflictException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
