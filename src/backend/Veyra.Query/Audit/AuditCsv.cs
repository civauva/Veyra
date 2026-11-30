using System.Globalization;
using System.Text;
using Veyra.Core.Audit;

namespace Veyra.Query.Audit;

/// <summary>
/// The audit trail as comma-separated values (RFC 4180), for a spreadsheet or an auditor's tool (ADR 0041).
/// </summary>
/// <remarks>
/// An audit record is written by whoever sends telemetry. A value that starts like a formula (<c>=</c>, <c>+</c>,
/// <c>-</c>, <c>@</c>, a tab, or a carriage return) gets a leading <c>'</c>, so a spreadsheet shows it as text instead
/// of running it.
/// </remarks>
internal static class AuditCsv
{
    /// <summary>The header row.</summary>
    public const string Header =
        "sequence,time,chainedAt,application,environment,action,actor,target,outcome,text,traceId,hash,"
        + "previousHash\r\n";

    /// <summary>One record's row.</summary>
    /// <param name="chained">The record.</param>
    /// <returns>The row, with its line end.</returns>
    public static string Row(ChainedAuditRecord chained)
    {
        ArgumentNullException.ThrowIfNull(chained);

        var record = chained.Record;
        string?[] values =
        [
            chained.Sequence.ToString(CultureInfo.InvariantCulture),
            record.Time.ToString("O", CultureInfo.InvariantCulture),
            chained.ChainedAt.ToString("O", CultureInfo.InvariantCulture),
            record.ServiceName,
            record.Environment,
            record.Action,
            record.Actor,
            record.Target,
            record.Outcome,
            record.Body,
            record.TraceId,
            chained.Hash,
            chained.PreviousHash,
        ];

        return string.Join(',', values.Select(Field)) + "\r\n";
    }

    /// <summary>
    /// One value, quoted when it holds a comma, quote, or line break, and kept from running as a formula.
    /// </summary>
    /// <param name="value">The value.</param>
    /// <returns>The field.</returns>
    public static string Field(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return string.Empty;
        }

        if (value[0] is '=' or '+' or '-' or '@' or '\t' or '\r')
        {
            value = "'" + value;
        }

        return value.AsSpan().IndexOfAny(",\"\r\n") >= 0
            ? new StringBuilder("\"").Append(value.Replace("\"", "\"\"", StringComparison.Ordinal)).Append('"')
                .ToString()
            : value;
    }
}
