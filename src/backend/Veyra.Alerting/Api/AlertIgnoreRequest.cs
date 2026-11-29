namespace Veyra.Alerting.Api;

/// <summary>Ignore a rule on one target (ADR 0031).</summary>
/// <param name="Rule">The rule's name, such as <c>disk-space</c>.</param>
/// <param name="Kind">The kind of block: <c>service</c>, <c>host</c>, <c>database</c>, or <c>container</c>.</param>
/// <param name="Name">The block's name, as its alerts name it.</param>
/// <param name="Part">The part, such as a disk, to ignore only that line; leave it out for every part.</param>
/// <param name="Hours">How long, from 1 to 8,760 hours; leave it out to ignore until someone undoes it.</param>
public sealed record AlertIgnoreRequest(string? Rule, string? Kind, string? Name, string? Part, int? Hours);
