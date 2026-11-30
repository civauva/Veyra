namespace Veyra.Query.Code;

/// <summary>How reading the code around a frame went (ADR 0034).</summary>
public enum CodeReadOutcome
{
    /// <summary>The lines were read.</summary>
    Read,

    /// <summary>No code source explains the service.</summary>
    NoSource,

    /// <summary>The repository has no such file at the revision.</summary>
    NotFound,

    /// <summary>The file is shorter than the frame's line.</summary>
    OutOfRange,

    /// <summary>The file is larger than the server reads.</summary>
    TooLarge,

    /// <summary>The provider refused the token, or the token is missing.</summary>
    Refused,

    /// <summary>The provider could not be reached in time, or answered with an error.</summary>
    Failed,
}
