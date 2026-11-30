using Veyra.Access.Users;

namespace Veyra.Access.SingleSignOn;

/// <summary>What a sign-in through the provider came to, or would come to in a test (VEY-13).</summary>
/// <param name="User">The person signed in, or who would be; <see langword="null"/> when refused.</param>
/// <param name="Problem">
/// Why they were refused, as a short code the sign-in page explains: <c>off</c>, <c>no-role</c>, <c>switched-off</c>,
/// <c>email-taken</c>, or <c>no-email</c>; <see langword="null"/> when they may sign in.
/// </param>
/// <param name="Created">Whether the sign-in created their Veyra user, or would.</param>
internal sealed record ProviderSignInResult(AccessUser? User, string? Problem, bool Created);
