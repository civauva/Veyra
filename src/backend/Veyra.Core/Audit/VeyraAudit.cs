namespace Veyra.Core.Audit;

/// <summary>The audit records Veyra writes about its own audit trail (ADR 0041).</summary>
public static class VeyraAudit
{
    /// <summary>The application that Veyra's own records name.</summary>
    public const string Service = "veyra";

    /// <summary>Someone listed or opened audit records.</summary>
    public const string Read = "veyra.audit.read";

    /// <summary>Someone exported audit records.</summary>
    public const string Export = "veyra.audit.export";

    /// <summary>Someone ran the check of the chain.</summary>
    public const string Check = "veyra.audit.check";

    /// <summary>An Admin let someone read the audit trail.</summary>
    public const string ReaderGranted = "veyra.audit.reader.granted";

    /// <summary>An Admin no longer lets someone read the audit trail.</summary>
    public const string ReaderRevoked = "veyra.audit.reader.revoked";

    /// <summary>The retention changed.</summary>
    public const string Retention = "veyra.audit.retention";

    /// <summary>An Admin made a team (ADR 0047).</summary>
    public const string TeamCreated = "veyra.access.team.created";

    /// <summary>An Admin changed what a team sees or may open.</summary>
    public const string TeamChanged = "veyra.access.team.changed";

    /// <summary>An Admin deleted a team.</summary>
    public const string TeamDeleted = "veyra.access.team.deleted";

    /// <summary>Someone was put in a team, by an Admin or by their single sign-on group.</summary>
    public const string MemberAdded = "veyra.access.team.member.added";

    /// <summary>Someone was taken out of a team, by an Admin or by their single sign-on group.</summary>
    public const string MemberRemoved = "veyra.access.team.member.removed";

    /// <summary>An Admin started viewing as someone (ADR 0047).</summary>
    public const string PreviewStarted = "veyra.access.view-as.started";

    /// <summary>An Admin stopped viewing as someone.</summary>
    public const string PreviewEnded = "veyra.access.view-as.ended";

    /// <summary>An Admin saved the topology catalog, from the map or Settings → Topology (ADR 0046).</summary>
    public const string TopologySaved = "veyra.topology.catalog.saved";

    /// <summary>Someone made, saved, or added to a topology map (ADR 0078).</summary>
    public const string TopologyMapSaved = "veyra.topology.map.saved";

    /// <summary>Someone deleted a topology map (ADR 0078).</summary>
    public const string TopologyMapDeleted = "veyra.topology.map.deleted";

    /// <summary>An Admin set or cleared a thing's display name (ADR 0072).</summary>
    public const string DisplayNameChanged = "veyra.things.display-name.changed";

    /// <summary>An Editor added an uptime check (ADR 0049).</summary>
    public const string CheckCreated = "veyra.uptime.check.created";

    /// <summary>An Editor changed, paused, or resumed an uptime check.</summary>
    public const string CheckChanged = "veyra.uptime.check.changed";

    /// <summary>An Editor deleted an uptime check.</summary>
    public const string CheckDeleted = "veyra.uptime.check.deleted";

    /// <summary>An Admin pinned a log property, so it is always indexed (ADR 0063, section 4).</summary>
    public const string PropertyPinned = "veyra.logs.property.pinned";

    /// <summary>An Admin unpinned a log property; Veyra keeps it only while queries ask for it.</summary>
    public const string PropertyUnpinned = "veyra.logs.property.unpinned";

    /// <summary>An Admin forbade indexing a log property; its indexes are dropped in the background.</summary>
    public const string PropertyForbidden = "veyra.logs.property.forbidden";

    /// <summary>An Admin allowed a forbidden log property to be indexed again.</summary>
    public const string PropertyAllowed = "veyra.logs.property.allowed";

    /// <summary>An Editor saved a new alert rule on a log query (ADR 0060, section 5).</summary>
    public const string LogRuleCreated = "veyra.alerts.log_rule.created";

    /// <summary>An Editor changed an alert rule on a log query: its query, count, level, channels, or switch.</summary>
    public const string LogRuleChanged = "veyra.alerts.log_rule.changed";

    /// <summary>An Editor deleted an alert rule on a log query; its open alerts resolve at the next check.</summary>
    public const string LogRuleDeleted = "veyra.alerts.log_rule.deleted";

    /// <summary>An Admin saved the log drop rules, which remove lines before they are queued (ADR 0060).</summary>
    public const string DropRulesChanged = "veyra.logs.drop-rules.changed";

    /// <summary>An Admin saved the log keep rules, which keep some lines past the retention (ADR 0060).</summary>
    public const string KeepRulesChanged = "veyra.logs.keep-rules.changed";

    /// <summary>An Admin created an agent key for an AI agent (ADR 0084).</summary>
    public const string AgentKeyCreated = "veyra.access.agent-key.created";

    /// <summary>An Admin revoked an agent key, which stops it at once (ADR 0084).</summary>
    public const string AgentKeyRevoked = "veyra.access.agent-key.revoked";

    /// <summary>An AI agent called one of Veyra's MCP tools, answered or refused (ADR 0084).</summary>
    public const string McpCall = "veyra.mcp.call";
}
