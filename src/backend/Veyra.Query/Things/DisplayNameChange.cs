namespace Veyra.Query.Things;

/// <summary>What a thing's display name was, and what it is now, for the audit trail.</summary>
/// <param name="Before">The name before, or <see langword="null"/> when it had none.</param>
/// <param name="After">The name now, or <see langword="null"/> when it was cleared.</param>
public sealed record DisplayNameChange(string? Before, string? After);
