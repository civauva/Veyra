namespace Veyra.Access.Api;

/// <summary>Whether the sign-in page offers single sign-on (VEY-13).</summary>
/// <param name="Enabled">Whether it is on and set up.</param>
/// <param name="Name">The provider's name on the button: "Sign in with Microsoft".</param>
public sealed record SingleSignOnOfferResponse(bool Enabled, string Name);
