using Microsoft.JSInterop;

namespace Veyra.Sample.BlazorWasm.Telemetry;

/// <summary>
/// One category's logger: hands warnings and errors to <c>veyraTelemetry.log</c> in <c>wwwroot/js/otel.js</c>.
/// </summary>
/// <param name="category">The logger's category, sent as the record's scope.</param>
/// <param name="js">The JavaScript runtime, or <see langword="null"/> before the SDK runs.</param>
internal sealed class BrowserTelemetryLogger(string category, Func<IJSInProcessRuntime?> js) : ILogger
{
    // A failing call into JavaScript is itself logged; this stops that from coming back here.
    [ThreadStatic]
    private static bool _forwarding;

    /// <inheritdoc/>
    public IDisposable? BeginScope<TState>(TState state)
        where TState : notnull => null;

    /// <inheritdoc/>
    public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Warning;

    /// <inheritdoc/>
    public void Log<TState>(
        LogLevel logLevel,
        EventId eventId,
        TState state,
        Exception? exception,
        Func<TState, Exception?, string> formatter)
    {
        ArgumentNullException.ThrowIfNull(formatter);

        if (!IsEnabled(logLevel) || _forwarding || js() is not { } runtime)
        {
            return;
        }

        _forwarding = true;

        try
        {
            runtime.InvokeVoid(
                "veyraTelemetry.log",
                logLevel.ToString(),
                category,
                formatter(state, exception),
                exception?.GetType().FullName,
                exception?.Message,
                exception?.ToString());
        }
        catch (JSException)
        {
            // Telemetry never breaks the app: a record that cannot be handed over is lost.
        }
        finally
        {
            _forwarding = false;
        }
    }
}
