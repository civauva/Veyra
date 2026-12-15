namespace Veyra.Access.SingleSignOn;

/// <summary>Who the identity provider says signed in (VEY-13, ADR 0008).</summary>
/// <param name="Issuer">The provider's issuer, as its token names it.</param>
/// <param name="Subject">The person's subject at the provider: stable for them, never reused.</param>
/// <param name="Email">Their email, or <see langword="null"/> when the provider sent none.</param>
/// <param name="Name">Their name, or <see langword="null"/>.</param>
/// <param name="Roles">The values of the roles claim.</param>
internal sealed record ProviderIdentity(
    string Issuer,
    string Subject,
    string? Email,
    string? Name,
    IReadOnlyList<string> Roles)
{
    /// <summary>The groups the provider says the person is in, which teams can follow (ADR 0047).</summary>
    public IReadOnlyList<string> Groups { get; init; } = [];

    /// <summary>
    /// Whether the provider vouched that the person owns <see cref="Email"/>, through its <c>email_verified</c> claim.
    /// Only a verified email may take over an existing account: anyone can type any email into some providers.
    /// </summary>
    public bool EmailVerified { get; init; }
}
