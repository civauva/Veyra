namespace Veyra.Query.Audit;

/// <summary>A page of the audit trail, newest first (ADR 0041).</summary>
/// <param name="Records">The records of the page.</param>
/// <param name="Next">The sequence number to ask for the next page with, or <see langword="null"/> at the end.</param>
/// <param name="Check">The latest check of the chain, or <see langword="null"/> before the first.</param>
public sealed record AuditListResponse(
    IReadOnlyList<AuditRecordResponse> Records,
    long? Next,
    AuditCheckResponse? Check);
