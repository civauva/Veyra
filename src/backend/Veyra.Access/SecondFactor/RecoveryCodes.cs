using System.Security.Cryptography;
using System.Text;

namespace Veyra.Access.SecondFactor;

/// <summary>
/// Single-use codes that stand in for the authenticator app when it is lost (ADR 0011). Each is eight characters,
/// shown as two groups of four, from an alphabet without the look-alikes 0, O, 1, and I: 40 random bits.
/// </summary>
internal static class RecoveryCodes
{
    /// <summary>How many codes a set has.</summary>
    public const int Count = 10;

    private const string _alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private const int _length = 8;

    // PBKDF2 rounds for each code: a check costs milliseconds, and trying every code costs as many times more.
    private const int _iterations = 100_000;

    private const int _hashLength = 32;

    // Keeps these salts apart from any other use of a person's ID.
    private static readonly byte[] _saltLabel = "veyra.recovery-code.v2"u8.ToArray();

    /// <summary>Makes a new set of distinct codes.</summary>
    /// <returns>The codes, as shown to the person.</returns>
    public static IReadOnlyList<string> Generate()
    {
        var codes = new HashSet<string>(StringComparer.Ordinal);

        while (codes.Count < Count)
        {
            var code = RandomNumberGenerator.GetString(_alphabet, _length);
            codes.Add($"{code[..4]}-{code[4..]}");
        }

        return [.. codes];
    }

    /// <summary>
    /// The stored form of a person's code: PBKDF2-SHA256 of the code without spaces and dashes, in upper case, salted
    /// with the person's ID. A code has only 40 random bits, so a fast unsalted hash of a stolen table could be searched
    /// for every account at once by hashing all possible codes; the salt makes that one search per account, and the
    /// iterations make each one slow.
    /// </summary>
    /// <remarks>The salt is the person's ID, not a random one, so a typed code is still found by its hash.</remarks>
    /// <param name="userId">The person the code belongs to.</param>
    /// <param name="typed">The code as typed or as generated.</param>
    /// <returns>The hash.</returns>
    public static byte[] Hash(Guid userId, string typed)
    {
        byte[] salt = [.. _saltLabel, .. userId.ToByteArray()];

        return Rfc2898DeriveBytes.Pbkdf2(
            Encoding.ASCII.GetBytes(Normalize(typed)),
            salt,
            _iterations,
            HashAlgorithmName.SHA256,
            _hashLength);
    }

    /// <summary>
    /// The stored form of codes made before they were salted: SHA-256 of the normalized code. Still accepted, so a set
    /// a person printed keeps working until they replace it.
    /// </summary>
    /// <param name="typed">The code as typed.</param>
    /// <returns>The hash.</returns>
    public static byte[] UnsaltedHash(string typed) => SHA256.HashData(Encoding.ASCII.GetBytes(Normalize(typed)));

    /// <summary>Whether typed text is shaped like a recovery code rather than a six-digit app code.</summary>
    /// <param name="typed">The text as typed.</param>
    /// <returns><see langword="true"/> for eight characters from the alphabet.</returns>
    public static bool LooksLikeOne(string typed)
    {
        var code = Normalize(typed);

        return code.Length == _length && code.All(character => _alphabet.Contains(character, StringComparison.Ordinal));
    }

    private static string Normalize(string typed) =>
        new([.. typed.Where(character => character is not (' ' or '-')).Select(char.ToUpperInvariant)]);
}
