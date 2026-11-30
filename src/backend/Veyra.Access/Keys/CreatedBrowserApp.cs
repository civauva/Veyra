namespace Veyra.Access.Keys;

/// <summary>
/// A browser app with its new send key, returned once when the app is added or its key replaced.
/// </summary>
/// <param name="App">The stored app.</param>
/// <param name="Secret">The full send key. Only its hash is stored, so it is never available again.</param>
internal sealed record CreatedBrowserApp(BrowserApp App, string Secret);
