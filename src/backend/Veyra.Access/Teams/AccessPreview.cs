using Veyra.Access.Users;

namespace Veyra.Access.Teams;

/// <summary>An Admin's View as preview: they see what the person sees, and change nothing (ADR 0047).</summary>
/// <param name="Admin">The Admin who previews.</param>
/// <param name="Person">The person whose access the preview shows.</param>
internal sealed record AccessPreview(AccessUser Admin, AccessUser Person);
