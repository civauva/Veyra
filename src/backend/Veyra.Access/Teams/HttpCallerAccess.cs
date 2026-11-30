using Microsoft.AspNetCore.Http;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// The current request's access (ADR 0047), as the session check left it on the request. Outside a signed-in request
/// it is <see cref="CallerAccess.Nobody"/>, so a forgotten check denies instead of allowing.
/// </summary>
/// <param name="http">The current request.</param>
internal sealed class HttpCallerAccess(IHttpContextAccessor http) : ICallerAccess
{
    /// <summary>The key under which the session check keeps the access on the request.</summary>
    public static readonly object Key = new();

    /// <summary>The key under which it keeps an Admin's View as preview.</summary>
    public static readonly object PreviewKey = new();

    /// <inheritdoc/>
    public CallerAccess Current =>
        http.HttpContext?.Items.TryGetValue(Key, out var access) is true && access is CallerAccess known
            ? known
            : CallerAccess.Nobody;

    /// <summary>Leaves a person's access on the request, for the policies and every module.</summary>
    /// <param name="context">The request.</param>
    /// <param name="access">The access.</param>
    public static void Set(HttpContext context, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(context);

        context.Items[Key] = access;
    }

    /// <summary>Marks the request as part of an Admin's View as preview (ADR 0047).</summary>
    /// <param name="context">The request.</param>
    /// <param name="preview">Who previews whom.</param>
    public static void SetPreview(HttpContext context, AccessPreview preview)
    {
        ArgumentNullException.ThrowIfNull(context);

        context.Items[PreviewKey] = preview;
    }

    /// <summary>The View as preview the request is part of, if any.</summary>
    /// <param name="context">The request.</param>
    /// <returns>Who previews whom, or <see langword="null"/>.</returns>
    public static AccessPreview? Preview(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);

        return context.Items.TryGetValue(PreviewKey, out var preview) ? preview as AccessPreview : null;
    }
}
