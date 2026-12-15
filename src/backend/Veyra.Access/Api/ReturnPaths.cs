namespace Veyra.Access.Api;

/// <summary>
/// Where a sign-in may send the browser afterwards: only a path inside Veyra, so a link cannot use the sign-in to send
/// someone to another site (an open redirect).
/// </summary>
internal static class ReturnPaths
{
    /// <summary>The path to go to, or the home page when the one asked for could lead elsewhere.</summary>
    /// <remarks>
    /// Browsers read <c>//host</c> as another site, a backslash as a slash, and drop tabs and line breaks from an
    /// address, so <c>/\host</c> and <c>/&#9;/host</c> lead elsewhere too. A path with a backslash or a control
    /// character is never one of Veyra's own, so it is refused whole rather than cleaned.
    /// </remarks>
    /// <param name="returnUrl">The path asked for, such as <c>/logs</c>.</param>
    /// <returns>The path, or <c>/</c>.</returns>
    public static string Local(string? returnUrl) =>
        returnUrl is { Length: > 0 } path
            && path[0] == '/'
            && !path.StartsWith("//", StringComparison.Ordinal)
            && !path.Any(character => character == '\\' || char.IsControl(character))
            ? path
            : "/";
}
