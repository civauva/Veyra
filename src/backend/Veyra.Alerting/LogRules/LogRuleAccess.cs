using Veyra.Core.Alerts;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// What a person may count with an alert rule on a log query (ADR 0047, VEY-245). A rule counts lines as they are
/// written, in every service of its environment, and its alert says whether they came; so a rule saved by someone whose
/// teams see less must keep to what they may read, as a search of theirs does, or its alert would tell them what they
/// may not see.
/// </summary>
internal static class LogRuleAccess
{
    /// <summary>
    /// The first thing in a rule the person may not count, by the field the editor shows it at.
    /// </summary>
    /// <param name="draft">The rule as it would be saved.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The problem, or <see langword="null"/> when the person may save the rule.</returns>
    public static LogRuleAccessProblem? Problem(LogRuleDraft draft, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(draft);
        ArgumentNullException.ThrowIfNull(access);

        var scope = access.Scope;

        // A rule without an environment counts every one, so only someone who sees every environment may save it.
        if (scope.Environments is not null && (draft.Environment is null || !scope.Sees(draft.Environment)))
        {
            return new LogRuleAccessProblem(
                "environment",
                $"Your teams see only {string.Join(", ", scope.Visible!)}, so the rule must count one of them.");
        }

        var root = LogQueryParser.Parse(draft.Query).Root;

        if (root is null)
        {
            return null;
        }

        // A team that sees only some blocks counts only the rule's own: the query must keep to it, whatever else it says.
        if (scope.Blocks is not null && !KeepsTo(root, draft.Subject))
        {
            var field = draft.Subject.Kind == AlertBlockKind.Host ? "host" : "service";

            return new LogRuleAccessProblem(
                "query",
                $"Your teams see only some services and hosts, so the query must keep to the rule's own: "
                + $"start it with {field}:{draft.Subject.Name} AND.");
        }

        return Sensitive(root, access) is { } title ? new LogRuleAccessProblem("query", title) : null;
    }

    // Whether every line the query matches is the subject's: a plain term on it, alone or beside others with AND.
    private static bool KeepsTo(LogQueryNode root, AlertSubject subject)
    {
        var field = subject.Kind switch
        {
            AlertBlockKind.Service => LogQueryField.Service,
            AlertBlockKind.Host => LogQueryField.Host,
            _ => (LogQueryField?)null,
        };

        bool Names(LogQueryNode node) =>
            node is LogQueryTerm term
            && term.Field == field
            && term.IsPlain
            && term.Values is null
            && string.Equals(term.Value, subject.Name, StringComparison.Ordinal);

        return field is not null && (Names(root) || (root is LogQueryAnd and && and.Operands.Any(Names)));
    }

    // The fields a search of theirs may not filter on, as reads refuse them (ADR 0047): a count on them would tell what
    // the hidden values hold. Terms under OR or NOT probe as well as plain ones.
    private static string? Sensitive(LogQueryNode root, CallerAccess access)
    {
        var terms = root.Terms().ToList();

        if (!access.ShowLogBodies && terms.Any(term => term.Field == LogQueryField.Text))
        {
            return SensitiveData.BodiesProblem;
        }

        if (!access.ShowRequestDetails && terms.Any(term => term.Field == LogQueryField.Stack))
        {
            return SensitiveData.DetailsProblem;
        }

        return SensitiveData.FilterProblem(
            terms.Where(term => term.Field == LogQueryField.Attribute).Select(term => term.Key!),
            access.ShowSqlText,
            access.ShowRequestDetails);
    }
}
