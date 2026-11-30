using Veyra.Access.SingleSignOn;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>What a test sign-in came to (VEY-13): who the provider said signed in, and what Veyra would do.</summary>
/// <param name="Issuer">The provider's issuer.</param>
/// <param name="Subject">The person's subject at the provider.</param>
/// <param name="Email">The email it sent, or <see langword="null"/>.</param>
/// <param name="Name">The name it sent, or <see langword="null"/>.</param>
/// <param name="Roles">The values of the roles claim it sent.</param>
/// <param name="Role">The role Veyra would give, or <see langword="null"/> when it would refuse.</param>
/// <param name="Existing">Whether the person has a Veyra user already.</param>
/// <param name="Problem">Why Veyra would refuse, or <see langword="null"/>; as on the sign-in page.</param>
/// <param name="Enabled">Whether single sign-on is switched on, so people may use it now.</param>
public sealed record SingleSignOnTestResponse(
    string Issuer,
    string Subject,
    string? Email,
    string? Name,
    IReadOnlyList<string> Roles,
    VeyraRole? Role,
    bool Existing,
    string? Problem,
    bool Enabled)
{
    /// <summary>Builds the response from a test.</summary>
    /// <param name="identity">Who the provider said signed in.</param>
    /// <param name="result">What Veyra would make of it.</param>
    /// <param name="settings">The settings, for whether single sign-on is on.</param>
    /// <returns>The response.</returns>
    internal static SingleSignOnTestResponse From(
        ProviderIdentity identity,
        ProviderSignInResult result,
        SingleSignOnOptions settings) => new(
        identity.Issuer,
        identity.Subject,
        identity.Email,
        identity.Name,
        identity.Roles,
        result.Problem is null ? result.User?.Role : null,
        result.User is not null && !result.Created,
        result.Problem,
        settings.Enabled);
}
