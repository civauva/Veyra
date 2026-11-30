using System.Security.Cryptography;
using Microsoft.AspNetCore.DataProtection;

namespace Veyra.Query.Code;

/// <summary>
/// Encrypts code sources' access tokens before they are stored (ADR 0034), with ASP.NET Data Protection and the key
/// ring that also protects session cookies, webhook URLs, and database passwords (the <c>veyra-keys</c> volume).
/// </summary>
/// <param name="provider">The Data Protection system.</param>
internal sealed class CodeTokenProtector(IDataProtectionProvider provider)
{
    // Its own purpose, so a token cannot be passed off as anything else protected with the same keys.
    private readonly IDataProtector _protector = provider.CreateProtector("Veyra.Query.CodeSourceToken.v1");

    /// <summary>Encrypts a token for storage.</summary>
    /// <param name="token">The token.</param>
    /// <returns>The encrypted text.</returns>
    public string Protect(string token) => _protector.Protect(token);

    /// <summary>Decrypts a stored token.</summary>
    /// <param name="protectedToken">The encrypted text.</param>
    /// <returns>
    /// The token, or <see langword="null"/> when it cannot be read, because the key ring was replaced.
    /// </returns>
    public string? Unprotect(string protectedToken)
    {
        try
        {
            return _protector.Unprotect(protectedToken);
        }
        catch (CryptographicException)
        {
            return null;
        }
    }
}
