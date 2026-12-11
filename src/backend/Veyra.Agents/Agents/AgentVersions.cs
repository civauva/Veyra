namespace Veyra.Agents.Agents;

/// <summary>
/// An agent's version against the one this Veyra pins (VEY-127). The programs on a machine stay at the version they
/// were installed with, while a Veyra release raises the pin, so an Admin learns which agents to install again.
/// </summary>
internal static class AgentVersions
{
    /// <summary>
    /// Compares the version an agent reports with the one Veyra expects, by release: the first two numbers. A
    /// release's patches count as the same version, because OpenTelemetry's 0.140.0 release ships a Collector that
    /// reports 0.140.1.
    /// </summary>
    /// <param name="reported">What the agent's Collector reports, such as <c>0.140.0</c> or <c>v0.140.0-dev</c>.</param>
    /// <param name="expected">The version Veyra pins.</param>
    /// <returns>How it stands; <see langword="null"/> when the agent has not said, or said something not a version.</returns>
    public static AgentVersionState? Of(string? reported, string expected)
    {
        if (Read(reported) is not { } version || Read(expected) is not { } pinned)
        {
            return null;
        }

        var order = new Version(version.Major, version.Minor).CompareTo(new Version(pinned.Major, pinned.Minor));

        return order < 0 ? AgentVersionState.Outdated : order > 0 ? AgentVersionState.Newer : AgentVersionState.Current;
    }

    /// <summary>
    /// Counts the releases an agent's version is behind the one Veyra expects, for the advice on an outdated agent: the
    /// difference of the second numbers, or one either way when the first differ.
    /// </summary>
    /// <param name="reported">What the agent's Collector reports.</param>
    /// <param name="expected">The version Veyra pins.</param>
    /// <returns>
    /// More than zero when older, zero for the same release, below zero when newer; <see langword="null"/> when the
    /// agent has not said, or said something not a version.
    /// </returns>
    public static int? ReleasesBehind(string? reported, string expected)
    {
        if (Read(reported) is not { } version || Read(expected) is not { } pinned)
        {
            return null;
        }

        return version.Major == pinned.Major
            ? pinned.Minor - version.Minor
            : Math.Sign(pinned.Major - version.Major);
    }

    // The numbers of a version, without a leading "v" or what follows "-" or "+", such as a pre-release or a build.
    private static Version? Read(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var core = text.Trim().TrimStart('v', 'V').Split('-', '+')[0];

        return Version.TryParse(core, out var version) ? version : null;
    }
}
