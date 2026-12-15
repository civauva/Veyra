using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.NotReporting;

/// <summary>
/// The database servers and hosts that stopped reporting, as the not-reporting rule last judged them (VEY-249). Their
/// other alerts are held while they are silent: a rule that reads no figure sees no blocking and no full disk, and
/// would close an alert about a problem nobody can see any more.
/// </summary>
internal sealed class SilentBlocks
{
    private volatile IReadOnlySet<(AlertBlockKind Kind, string Name)> _silent =
        new HashSet<(AlertBlockKind, string)>();

    /// <summary>Replaces what is silent with the rule's newest judgement.</summary>
    /// <param name="blocks">The silent blocks.</param>
    public void Set(IEnumerable<(AlertBlockKind Kind, string Name)> blocks) =>
        _silent = blocks.ToHashSet();

    /// <summary>Whether an alert of a rule on a subject is held open instead of closing.</summary>
    /// <param name="rule">The rule whose alert would close.</param>
    /// <param name="subject">Its subject; a part, such as one database, is held with its server.</param>
    /// <returns><see langword="true"/> while the subject's block is silent, for every rule but this one.</returns>
    public bool Holds(string rule, AlertSubject subject)
    {
        ArgumentNullException.ThrowIfNull(subject);

        return rule != AlertRules.NotReporting && _silent.Contains((subject.Kind, subject.Name));
    }
}
