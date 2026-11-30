using Veyra.Core.Security;

namespace Veyra.Access.SingleSignOn;

/// <summary>
/// A person's Veyra role from the roles or groups their identity provider sends (VEY-13, ADR 0008). Pure logic, tested
/// without a provider.
/// </summary>
internal static class ProviderRoles
{
    /// <summary>
    /// Maps the claim's values to a role: the highest role any value names, else the default role, else none.
    /// </summary>
    /// <param name="values">The values of the roles claim the provider sent.</param>
    /// <param name="options">The values that name each role, and the default.</param>
    /// <returns>The role, or <see langword="null"/> when the person may not sign in.</returns>
    public static VeyraRole? Map(IEnumerable<string> values, SingleSignOnOptions options)
    {
        ArgumentNullException.ThrowIfNull(values);
        ArgumentNullException.ThrowIfNull(options);

        var sent = values.Select(value => value.Trim()).ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var (role, named) in new[]
        {
            (VeyraRole.Admin, options.AdminValues),
            (VeyraRole.Editor, options.EditorValues),
            (VeyraRole.Viewer, options.ViewerValues),
        })
        {
            if (Split(named).Any(sent.Contains))
            {
                return role;
            }
        }

        return Enum.TryParse<VeyraRole>(options.DefaultRole, ignoreCase: true, out var fallback)
            && Enum.IsDefined(fallback)
                ? fallback
                : null;
    }

    private static string[] Split(string values) =>
        values.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
}
