namespace Veyra.Mcp.Tools;

/// <summary>An agent passed a tool an argument it does not take; the message says what it takes.</summary>
public sealed class ToolArgumentException : Exception
{
    /// <summary>Creates the exception.</summary>
    public ToolArgumentException()
    {
    }

    /// <summary>Creates the exception with what the tool takes.</summary>
    /// <param name="message">What the tool takes.</param>
    public ToolArgumentException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with what the tool takes and the cause.</summary>
    /// <param name="message">What the tool takes.</param>
    /// <param name="innerException">The cause.</param>
    public ToolArgumentException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
