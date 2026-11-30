namespace Veyra.Access.SingleSignOn;

/// <summary>What the single sign-on settings must hold (VEY-13).</summary>
internal static class SingleSignOnRules
{
    /// <summary>
    /// The roles a person may get when no claim value names one, and <c>None</c>, which refuses them.
    /// </summary>
    public static readonly string[] Roles = ["Viewer", "Editor", "Admin", "None"];

    /// <summary>
    /// Whether an issuer URL is acceptable: https, or http to the machine itself, as a provider on a developer's
    /// machine or in the tests is.
    /// </summary>
    /// <param name="value">The URL.</param>
    /// <returns><see langword="true"/> when Veyra may fetch the provider's configuration from it.</returns>
    public static bool IsIssuerUrl(string value) =>
        Uri.TryCreate(value.Trim(), UriKind.Absolute, out var uri)
        && (uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback));
}
