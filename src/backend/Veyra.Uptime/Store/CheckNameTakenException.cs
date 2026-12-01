namespace Veyra.Uptime.Store;

/// <summary>Another check of the environment already has the name; names are unique within an environment.</summary>
public sealed class CheckNameTakenException : Exception
{
    /// <summary>Creates the exception with its standard message.</summary>
    public CheckNameTakenException()
        : base("Another check of this environment already has this name.")
    {
    }

    /// <summary>Creates the exception with a message.</summary>
    /// <param name="message">The message.</param>
    public CheckNameTakenException(string message)
        : base(message)
    {
    }

    /// <summary>Creates the exception with a message and its cause.</summary>
    /// <param name="message">The message.</param>
    /// <param name="innerException">The cause.</param>
    public CheckNameTakenException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
