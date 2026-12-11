namespace Veyra.Core.Metrics.Health;

/// <summary>How long a server's sessions waited on one wait type over a period.</summary>
/// <param name="Type">The wait type, such as <c>LCK_M_X</c>.</param>
/// <param name="Words">What it means in a few words, such as "Waiting for a lock".</param>
/// <param name="Seconds">The seconds waited.</param>
public sealed record WaitTotal(string Type, string Words, double Seconds);
