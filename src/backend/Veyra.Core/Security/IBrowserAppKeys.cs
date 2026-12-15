namespace Veyra.Core.Security;

/// <summary>
/// Checks the send keys of browser apps (ADR 0038). The Access module implements it; the Ingestion module calls it for
/// every request to <c>/browser/v1/*</c>, without referencing the Access module.
/// </summary>
public interface IBrowserAppKeys
{
    /// <summary>
    /// Checks a key taken from the <c>Authorization: Bearer</c> header of a browser request.
    /// </summary>
    /// <remarks>
    /// Results are cached for a short time, so most calls do not touch the database. A change on Settings clears the
    /// cache at once, so a replaced key stops at once.
    /// </remarks>
    /// <param name="presentedKey">The key exactly as the browser sent it, without the <c>Bearer </c> prefix.</param>
    /// <param name="cancellationToken">Cancels the check when the request is aborted.</param>
    /// <returns>The app the key belongs to, or <see langword="null"/> when it is no browser app's key.</returns>
    ValueTask<BrowserAppCheck?> ValidateAsync(string presentedKey, CancellationToken cancellationToken);

    /// <summary>
    /// Whether any browser app allows the origin. A CORS preflight carries no key, so it is answered for every
    /// origin that one of the apps lists; the request that follows is checked against its own app.
    /// </summary>
    /// <param name="origin">The <c>Origin</c> header of the preflight.</param>
    /// <param name="cancellationToken">Cancels the check when the request is aborted.</param>
    /// <returns><see langword="true"/> when an app lists the origin, ignoring case.</returns>
    ValueTask<bool> AllowsOriginAsync(string origin, CancellationToken cancellationToken);

    /// <summary>
    /// Finds the browser app Veyra writes as a service and environment (ADR 0086), for the catch rules made on its page.
    /// </summary>
    /// <param name="service">The app's service.</param>
    /// <param name="environment">The app's environment.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The app, or <see langword="null"/> when the service is no browser app.</returns>
    ValueTask<BrowserAppCheck?> FindAsync(string service, string environment, CancellationToken cancellationToken);
}
