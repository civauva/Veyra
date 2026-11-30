namespace Veyra.Alerting.Digest;

/// <summary>A digest as it is emailed: a subject and a plain-text body.</summary>
/// <param name="Week">The week it covers.</param>
/// <param name="Subject">The subject, without Veyra's prefix.</param>
/// <param name="Body">The body.</param>
internal sealed record WeeklyDigest(DigestWeek Week, string Subject, string Body);
