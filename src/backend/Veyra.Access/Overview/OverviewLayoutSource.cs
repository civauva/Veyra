namespace Veyra.Access.Overview;

/// <summary>Whose layout a person's Overview shows (ADR 0046).</summary>
internal enum OverviewLayoutSource
{
    /// <summary>The person's own, saved with Customize.</summary>
    Own,

    /// <summary>The default an Admin set for everyone without their own.</summary>
    Default,

    /// <summary>Veyra's own board, when neither exists.</summary>
    Veyra,
}
