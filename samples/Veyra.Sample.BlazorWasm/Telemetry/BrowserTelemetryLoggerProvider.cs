using Microsoft.JSInterop;

namespace Veyra.Sample.BlazorWasm.Telemetry;

/// <summary>
/// Forwards the app's errors to the OpenTelemetry JavaScript SDK, which sends them to Veyra as log records with
/// <c>exception.type</c>, <c>exception.message</c>, and <c>exception.stacktrace</c>.
/// </summary>
/// <remarks>
/// .NET in the browser has no mature OpenTelemetry exporter, so the app's own logger hands errors to JavaScript. Blazor
/// logs unhandled exceptions as critical errors, so they arrive here too. Until <see cref="Attach"/> is called, nothing
/// is forwarded.
/// </remarks>
internal sealed class BrowserTelemetryLoggerProvider : ILoggerProvider
{
    private IJSInProcessRuntime? _js;

    /// <summary>Starts forwarding, once the JavaScript SDK runs.</summary>
    /// <param name="js">Blazor's JavaScript runtime, which in WebAssembly calls JavaScript synchronously.</param>
    public void Attach(IJSInProcessRuntime js) => _js = js;

    /// <inheritdoc/>
    public ILogger CreateLogger(string categoryName) => new BrowserTelemetryLogger(categoryName, () => _js);

    /// <inheritdoc/>
    public void Dispose()
    {
    }
}
