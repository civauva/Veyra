namespace Veyra.Core.Security;

/// <summary>
/// The access of the person making the current request (ADR 0047). The Access module computes it when it checks the
/// session; every other module reads it here, so none references Access.
/// </summary>
public interface ICallerAccess
{
    /// <summary>The current person's access; <see cref="CallerAccess.Nobody"/> outside a signed-in request.</summary>
    CallerAccess Current { get; }
}
