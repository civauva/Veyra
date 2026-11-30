namespace Veyra.Core.Security;

/// <summary>
/// What one team lets its people see (ADR 0047): its environments, and within them its blocks. A person sees what any
/// of their teams' grants covers, each grant on its own, so one team's blocks never widen another's environments.
/// </summary>
/// <param name="Environments">The environments, or <see langword="null"/> for every one.</param>
/// <param name="Blocks">
/// The blocks and systems (<c>system:</c> and its ID), or <see langword="null"/> for every block of the environments.
/// </param>
public sealed record ScopeGrant(IReadOnlyCollection<string>? Environments, IReadOnlyCollection<string>? Blocks);
