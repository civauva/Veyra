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
}
