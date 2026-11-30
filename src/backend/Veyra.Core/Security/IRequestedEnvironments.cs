namespace Veyra.Core.Security;

/// <summary>
/// A request object that names environments, such as the filters of the trace list. The environment check of every
/// request (ADR 0047) reads them as it reads a parameter named <c>environment</c>.
/// </summary>
public interface IRequestedEnvironments
{
    /// <summary>The environments the request names; <see langword="null"/> or empty for none.</summary>
    IReadOnlyCollection<string>? RequestedEnvironments { get; }
}
