namespace Veyra.Alerting.Routing;

/// <summary>What a person's own emails are about (ADR 0065).</summary>
public enum NotifyAbout
{
    /// <summary>Only the things they follow; the default, so nobody is flooded on the first day.</summary>
    Following,

    /// <summary>Everything their teams see.</summary>
    Everything,
}
