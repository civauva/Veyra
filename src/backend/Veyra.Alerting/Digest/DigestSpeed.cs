using Veyra.Alerting.NPlusOne;

namespace Veyra.Alerting.Digest;

/// <summary>The digest's Speed part (VEY-123): the slowest services, and the N+1s that began or came back.</summary>
/// <param name="Slowest">The slowest services by p95, slowest first.</param>
/// <param name="NPlusOnes">The N+1s of the week.</param>
internal sealed record DigestSpeed(IReadOnlyList<DigestServiceSpeed> Slowest, NPlusOneWeek NPlusOnes);
