using System.ComponentModel.DataAnnotations;
using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>A property to index (ADR 0060, section 4).</summary>
/// <param name="Name">The attribute's key, such as <c>Elapsed</c>: letters, digits, and <c>. _ - / @</c>.</param>
/// <param name="Kind">
/// <c>Text</c> for equality, lists, prefixes, and comparisons with text; <c>Number</c> for comparisons with a number.
/// </param>
public sealed record LogPropertyInput(
    [Required, StringLength(LogPropertyNames.Longest, MinimumLength = 1)] string Name,
    LogPropertyKind Kind);
