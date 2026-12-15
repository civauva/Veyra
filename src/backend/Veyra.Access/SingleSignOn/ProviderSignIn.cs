using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Access.History;
using Veyra.Access.SecondFactor;
using Veyra.Access.Sessions;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Core.Security;

namespace Veyra.Access.SingleSignOn;

/// <summary>
/// Signs a person in from what the single sign-on provider vouched for (VEY-13, ADR 0008): they are the provider's
/// issuer and subject; their first sign-in creates their Veyra user, without a password; every sign-in sets their role
/// from the provider's roles claim. The second factor is the provider's (ADR 0011).
/// </summary>
/// <param name="store">The users.</param>
/// <param name="signIns">The sign-in history.</param>
/// <param name="secondFactors">Whether an account has a second factor, which an email match must not bypass.</param>
/// <param name="teams">The teams, which follow the person's single sign-on groups (ADR 0047).</param>
/// <param name="options">The single sign-on settings, read on every sign-in.</param>
/// <param name="clock">The time of a sign-in.</param>
/// <param name="logger">Receives who signed in and who was refused.</param>
internal sealed partial class ProviderSignIn(
    UserStore store,
    SignInEventStore signIns,
    SecondFactorStore secondFactors,
    TeamService teams,
    IOptionsMonitor<AccessOptions> options,
    TimeProvider clock,
    ILogger<ProviderSignIn> logger)
{
    /// <summary>Signs a person in: finds or creates them, sets their role, and records the sign-in.</summary>
    /// <param name="identity">Who the provider says signed in.</param>
    /// <param name="client">Where the sign-in comes from.</param>
    /// <param name="cancellationToken">Cancels the sign-in.</param>
    /// <returns>The person, or why they were refused.</returns>
    public async Task<ProviderSignInResult> SignInAsync(
        ProviderIdentity identity,
        SignInClient client,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(client);

        if (!options.CurrentValue.SingleSignOn.Enabled)
        {
            return new ProviderSignInResult(null, "off", false);
        }

        var planned = await PlanAsync(identity, cancellationToken);
        var now = clock.GetUtcNow();

        if (planned.Problem is { } problem)
        {
            if (planned.User is { } known)
            {
                var outcome = problem == "switched-off" ? SignInOutcome.SwitchedOff : SignInOutcome.NoRoleFromProvider;
                await signIns.RecordAsync(known.Id, now, outcome, client.Address, client.UserAgent, cancellationToken);
            }

            LogRefused(identity.Subject, problem);

            return planned with { User = null };
        }

        var user = planned.User!;

        if (planned.Created)
        {
            await store.InsertAsync(user, cancellationToken);
        }
        else
        {
            var stored = await store.FindByIdAsync(user.Id, cancellationToken);

            if (stored is not null && stored.Role != user.Role)
            {
                if (await IsLastActiveAdminAsync(stored, user.Role, cancellationToken))
                {
                    // The provider must not leave Veyra without an Admin, as an Admin on the Users screen cannot.
                    LogKeptLastAdmin(user.Id, user.Role);
                    user = user with { Role = VeyraRole.Admin };
                }
                else
                {
                    await store.UpdateAsync(user.Id, user.Role, null, null, cancellationToken);
                }
            }
        }

        if (!await store.HasProviderAsync(user.Id, cancellationToken))
        {
            await store.LinkProviderAsync(user.Id, identity.Issuer, identity.Subject, cancellationToken);
        }

        // Teams that follow a single sign-on group gain and lose their members at each sign-in (ADR 0047).
        await teams.FollowGroupsAsync(user, identity.Groups, cancellationToken);
        await store.RecordSignInAsync(user.Id, now, null, cancellationToken);
        await signIns.RecordAsync(
            user.Id,
            now,
            SignInOutcome.SignedInWithProvider,
            client.Address,
            client.UserAgent,
            cancellationToken);
        LogSignedIn(user.Id, planned.Created);

        return planned with { User = user with { LastSignInAt = now } };
    }

    /// <summary>
    /// What a sign-in would come to, for Test sign-in on the Settings screen: nothing is stored, and it works while
    /// single sign-on is still off.
    /// </summary>
    /// <param name="identity">Who the provider says signed in.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Who they would be, or why they would be refused.</returns>
    public Task<ProviderSignInResult> PreviewAsync(ProviderIdentity identity, CancellationToken cancellationToken) =>
        PlanAsync(identity, cancellationToken);

    private async Task<ProviderSignInResult> PlanAsync(ProviderIdentity identity, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(identity);

        var settings = options.CurrentValue.SingleSignOn;
        var role = ProviderRoles.Map(identity.Roles, settings);
        var known = await store.FindByProviderAsync(identity.Issuer, identity.Subject, cancellationToken);

        if (known is null && !string.IsNullOrWhiteSpace(identity.Email))
        {
            var sameEmail = await store.FindByEmailAsync(identity.Email, cancellationToken);

            if (sameEmail is not null)
            {
                if (!await MayTakeOverAsync(sameEmail, identity, settings, cancellationToken))
                {
                    return new ProviderSignInResult(null, "email-taken", false);
                }

                known = sameEmail;
            }
        }

        if (known is not null)
        {
            if (known.Disabled)
            {
                return new ProviderSignInResult(known, "switched-off", false);
            }

            return role is { } kept
                ? new ProviderSignInResult(known with { Role = kept }, null, false)
                : new ProviderSignInResult(known, "no-role", false);
        }

        if (role is not { } newRole)
        {
            return new ProviderSignInResult(null, "no-role", false);
        }

        if (string.IsNullOrWhiteSpace(identity.Email))
        {
            return new ProviderSignInResult(null, "no-email", false);
        }

        var email = identity.Email.Trim();
        var user = new AccessUser(
            Id: Guid.CreateVersion7(),
            Email: email,
            DisplayName: string.IsNullOrWhiteSpace(identity.Name) ? email : identity.Name.Trim(),
            Role: newRole,
            Disabled: false,
            PasswordHash: null,
            FailedSignIns: 0,
            LockedUntil: null,
            CreatedAt: clock.GetUtcNow(),
            LastSignInAt: null);

        return new ProviderSignInResult(user, null, true);
    }

    // Taking over an account by its email trusts the provider with it: only when the Admin said the provider checks
    // emails and the provider vouched for this one. Never an account tied to another identity already, never an
    // Admin's, and never one with a second factor, which the takeover would silently bypass.
    private async Task<bool> MayTakeOverAsync(
        AccessUser account,
        ProviderIdentity identity,
        SingleSignOnOptions settings,
        CancellationToken cancellationToken) =>
        settings.MatchByEmail
            && identity.EmailVerified
            && account.Role != VeyraRole.Admin
            && !await store.HasProviderAsync(account.Id, cancellationToken)
            && await secondFactors.FindAsync(account.Id, cancellationToken) is not { Enabled: true };

    private async Task<bool> IsLastActiveAdminAsync(
        AccessUser stored,
        VeyraRole newRole,
        CancellationToken cancellationToken) =>
        stored is { Role: VeyraRole.Admin, Disabled: false }
            && newRole != VeyraRole.Admin
            && await store.CountActiveAdminsAsync(cancellationToken) <= 1;

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Security: single sign-on kept user {UserId} Admin, not {Role}: they are the last active Admin")]
    private partial void LogKeptLastAdmin(Guid userId, VeyraRole role);

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "User {UserId} signed in through single sign-on (new: {Created})")]
    private partial void LogSignedIn(Guid userId, bool created);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Single sign-on refused subject {Subject}: {Problem}")]
    private partial void LogRefused(string subject, string problem);
}
