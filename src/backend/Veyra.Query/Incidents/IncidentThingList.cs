using Veyra.Query.Incidents.Api;

namespace Veyra.Query.Incidents;

/// <summary>An incident's things, the likely cause first, and why it is the cause (ADR 0058).</summary>
/// <param name="Reason"><see cref="IncidentThings.DependedOn"/> or <see cref="IncidentThings.FirstAlert"/>.</param>
/// <param name="Items">The things.</param>
internal sealed record IncidentThingList(string Reason, IReadOnlyList<IncidentThingResponse> Items);
