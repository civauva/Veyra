namespace Veyra.Alerting.Alerts;

/// <summary>
/// The time an alert's chart covers: the range the person chose in the shell (ADR 0022). Without one, the chart runs
/// around the alert itself.
/// </summary>
/// <param name="From">The start of the window, inclusive.</param>
/// <param name="To">The end of the window; a window that ends after now ends now.</param>
internal sealed record AlertWindow(DateTimeOffset From, DateTimeOffset To);
