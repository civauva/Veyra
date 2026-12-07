using System.ComponentModel.DataAnnotations;
using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>A property to forbid indexing (ADR 0063, section 4).</summary>
/// <param name="Name">The attribute's key, such as <c>user.email</c>.</param>
public sealed record LogPropertyForbidInput(
    [Required, StringLength(LogPropertyNames.Longest, MinimumLength = 1)] string Name);
