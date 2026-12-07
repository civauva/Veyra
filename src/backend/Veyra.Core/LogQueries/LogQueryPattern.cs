using System.Text;

namespace Veyra.Core.LogQueries;

/// <summary>
/// A wildcard value of a log query (ADR 0060): <c>*</c> stands for any run of characters, every other character for
/// itself, and the pattern matches the whole value, case and all. The SQL reads it as <c>LIKE</c>, so both agree.
/// </summary>
public static class LogQueryPattern
{
    /// <summary>Whether a value matches a pattern, without allocating.</summary>
    /// <param name="pattern">The pattern, with <c>*</c> as the wildcard.</param>
    /// <param name="value">The value.</param>
    /// <returns><see langword="true"/> when the whole value matches.</returns>
    public static bool IsMatch(string pattern, string value)
    {
        ArgumentNullException.ThrowIfNull(pattern);
        ArgumentNullException.ThrowIfNull(value);

        // Greedy matching with one step back to the last star: linear for all but pathological patterns.
        int p = 0, v = 0, star = -1, resume = 0;

        while (v < value.Length)
        {
            if (p < pattern.Length && pattern[p] == '*')
            {
                star = p++;
                resume = v;
            }
            else if (p < pattern.Length && pattern[p] == value[v])
            {
                p++;
                v++;
            }
            else if (star >= 0)
            {
                p = star + 1;
                v = ++resume;
            }
            else
            {
                return false;
            }
        }

        while (p < pattern.Length && pattern[p] == '*')
        {
            p++;
        }

        return p == pattern.Length;
    }

    /// <summary>
    /// The pattern as a <c>LIKE</c> pattern, with the characters <c>LIKE</c> reads escaped by a backslash.
    /// </summary>
    /// <param name="pattern">The pattern, with <c>*</c> as the wildcard.</param>
    /// <returns>The <c>LIKE</c> pattern, for the default escape character.</returns>
    public static string ToLike(string pattern)
    {
        ArgumentNullException.ThrowIfNull(pattern);

        var like = new StringBuilder(pattern.Length + 4);

        foreach (var character in pattern)
        {
            switch (character)
            {
                case '*':
                    like.Append('%');
                    break;

                case '%' or '_' or '\\':
                    like.Append('\\').Append(character);
                    break;

                default:
                    like.Append(character);
                    break;
            }
        }

        return like.ToString();
    }
}
