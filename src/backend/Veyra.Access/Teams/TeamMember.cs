namespace Veyra.Access.Teams;

/// <summary>A person in a team (ADR 0047).</summary>
/// <param name="UserId">The person's ID.</param>
/// <param name="FromGroup">Whether their single sign-on group put them there, so a later sign-in may take them out.</param>
internal sealed record TeamMember(Guid UserId, bool FromGroup);
