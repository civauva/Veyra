namespace Veyra.Query.Overview.Headline;

/// <summary>A thing that stopped reporting, with when it was last heard from.</summary>
/// <param name="Kind">Its kind, such as <c>host</c>.</param>
/// <param name="Name">Its name.</param>
/// <param name="LastSeen">When it last reported.</param>
/// <param name="Id">Its id, <c>kind:environment:name</c>, which its page's address uses.</param>
internal sealed record QuietThing(string Kind, string Name, DateTimeOffset LastSeen, string? Id = null);
