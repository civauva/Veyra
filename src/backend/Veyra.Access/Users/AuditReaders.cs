using Veyra.Core.Audit;

namespace Veyra.Access.Users;

/// <summary>
/// Lets people read the audit trail besides the Admins (VEY-100, ADR 0041), and records every change of that in the
/// trail itself, so who could read it is as checkable as what it holds.
/// </summary>
/// <param name="store">The users.</param>
/// <param name="audit">The audit trail.</param>
/// <param name="clock">The time of a change.</param>
internal sealed class AuditReaders(UserStore store, IAuditWriter audit, TimeProvider clock)
{
    /// <summary>Lets a person read the audit trail, or no longer.</summary>
    /// <param name="id">The person.</param>
    /// <param name="auditor">Whether they may read it.</param>
    /// <param name="actorEmail">The Admin who changed it.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns><see langword="false"/> when no user has the ID.</returns>
    public async Task<bool> SetAsync(Guid id, bool auditor, string actorEmail, CancellationToken cancellationToken)
    {
        var user = await store.FindByIdAsync(id, cancellationToken);

        if (user is null)
        {
            return false;
        }

        if (user.Auditor == auditor)
        {
            return true;
        }

        await store.SetAuditorAsync(id, auditor, cancellationToken);
        await audit.WriteAsync(
            [
                new AuditRecord(
                    clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    auditor ? VeyraAudit.ReaderGranted : VeyraAudit.ReaderRevoked,
                    actorEmail,
                    $"user {user.Email}",
                    "success",
                    auditor
                        ? $"{actorEmail} let {user.Email} read the audit trail."
                        : $"{actorEmail} no longer lets {user.Email} read the audit trail.",
                    null,
                    null,
                    new Dictionary<string, string> { ["enduser.id"] = actorEmail },
                    new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service }),
            ],
            cancellationToken);

        return true;
    }
}
