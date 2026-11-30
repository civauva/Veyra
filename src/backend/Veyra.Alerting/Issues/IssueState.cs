namespace Veyra.Alerting.Issues;

/// <summary>Where an issue stands (ADR 0036). The names are stored.</summary>
public enum IssueState
{
    /// <summary>It needs a look.</summary>
    Open,

    /// <summary>Someone fixed it; it reopens as a regression when seen again.</summary>
    Resolved,

    /// <summary>Someone chose to live with it; it stays ignored, and its counts go on.</summary>
    Ignored,
}
