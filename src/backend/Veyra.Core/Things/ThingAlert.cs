using Veyra.Core.Alerts;

namespace Veyra.Core.Things;

/// <summary>An open alert on a thing, as far as the strip of its page needs it (ADR 0058).</summary>
/// <param name="Rule">The rule that raised it, such as <c>error-rate</c>.</param>
/// <param name="Severity">How serious it is now.</param>
public sealed record ThingAlert(string Rule, AlertSeverity Severity);
