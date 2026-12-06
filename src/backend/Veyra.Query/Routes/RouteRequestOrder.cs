namespace Veyra.Query.Routes;

/// <summary>The orders a route's requests are listed in, on the server.</summary>
internal static class RouteRequestOrder
{
    /// <summary>The slowest first, then the newest.</summary>
    public const string Slowest = "slowest";

    /// <summary>The newest first.</summary>
    public const string Newest = "newest";

    /// <summary>Whether a text is one of the orders; null or empty is <see cref="Slowest"/>.</summary>
    /// <param name="text">The order asked for.</param>
    /// <param name="order">The order.</param>
    /// <returns>Whether it is one.</returns>
    public static bool TryParse(string? text, out string order)
    {
        order = string.IsNullOrEmpty(text) ? Slowest : text;

        return order is Slowest or Newest;
    }
}
