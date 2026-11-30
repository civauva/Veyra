namespace Veyra.Core.Telemetry;

/// <summary>
/// A log record together with the ID Veyra gave it when storing it.
/// </summary>
/// <param name="Id">
/// The storage ID: one identity for every day, given in the order records are stored, which orders records with equal
/// timestamps and lets issues read the records stored after a bookmark (ADR 0036). Records are stored by one writer,
/// so a record stored later never has a lower ID.
/// </param>
/// <param name="Record">The record.</param>
public sealed record StoredLogRecord(long Id, LogRecord Record);
