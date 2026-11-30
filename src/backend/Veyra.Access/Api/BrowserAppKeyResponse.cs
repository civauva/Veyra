namespace Veyra.Access.Api;

/// <summary>A browser app with its new send key. The key is never shown again.</summary>
/// <param name="App">The app.</param>
/// <param name="Secret">The full send key, to configure in the app.</param>
public sealed record BrowserAppKeyResponse(BrowserAppResponse App, string Secret);
