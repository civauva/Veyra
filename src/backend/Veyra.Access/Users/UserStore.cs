using Npgsql;
using Veyra.Core.Security;

namespace Veyra.Access.Users;

/// <summary>
/// Reads and writes users in <c>access.user_account</c>.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class UserStore(NpgsqlDataSource dataSource)
{
    /// <summary>
    /// The columns <see cref="ReadUser"/> reads, in order, so other stores can join users without a second query.
    /// The table must be aliased <c>u</c>.
    /// </summary>
    internal const string Columns =
        "u.id, u.email, u.display_name, u.role, u.disabled, u.password_hash, u.failed_sign_ins, u.locked_until, "
        + "u.created_at, u.last_sign_in_at, u.team, u.time_zone, u.look, u.auditor, u.show_empty_panels, u.open_only_item";

    /// <summary>How many columns <see cref="Columns"/> has.</summary>
    internal const int ColumnCount = 14;

    // Serialises first-run setup, so two people using the setup link at the same moment cannot both become admin.
    private const long _setupLockKey = 0x5665797261_01;

    // PostgreSQL's error code for a violated unique constraint.
    private const string _uniqueViolation = "23505";

    /// <summary>Counts all users, including disabled ones.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The number of users.</returns>
    public async Task<long> CountAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT count(*) FROM access.user_account");

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Counts administrators who are not disabled.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The number of active administrators.</returns>
    public async Task<long> CountActiveAdminsAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT count(*) FROM access.user_account WHERE role = $1 AND NOT disabled");
        command.Parameters.AddWithValue((short)VeyraRole.Admin);

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Finds a user by email, ignoring case.</summary>
    /// <param name="email">The email address.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The user, or <see langword="null"/>.</returns>
    public async Task<AccessUser?> FindByEmailAsync(string email, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {Columns} FROM access.user_account u WHERE u.email_normalized = $1");
        command.Parameters.AddWithValue(AccessUser.Normalize(email));

        return await ReadSingleAsync(command, cancellationToken);
    }

    /// <summary>Finds a user by ID.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The user, or <see langword="null"/>.</returns>
    public async Task<AccessUser?> FindByIdAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {Columns} FROM access.user_account u WHERE u.id = $1");
        command.Parameters.AddWithValue(id);

        return await ReadSingleAsync(command, cancellationToken);
    }

    /// <summary>Lists all users, ordered by email.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The users.</returns>
    public async Task<IReadOnlyList<AccessUser>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {Columns} FROM access.user_account u ORDER BY u.email_normalized");

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <summary>Stores a new user.</summary>
    /// <param name="user">The user to store.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>A task that completes when the user is stored.</returns>
    /// <exception cref="AccessConflictException">A user with the same email already exists.</exception>
    public async Task InsertAsync(AccessUser user, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        await InsertAsync(connection, user, cancellationToken);
    }

    /// <summary>
    /// Stores the first administrator, but only while no user exists.
    /// </summary>
    /// <param name="user">The administrator to store.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>
    /// <see langword="true"/> when the user was stored; <see langword="false"/> when users already exist.
    /// </returns>
    public async Task<bool> InsertFirstAdminAsync(AccessUser user, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await using (var lockCommand = new NpgsqlCommand($"SELECT pg_advisory_xact_lock({_setupLockKey})", connection))
        {
            await lockCommand.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var countCommand = new NpgsqlCommand("SELECT count(*) FROM access.user_account", connection))
        {
            if ((long)(await countCommand.ExecuteScalarAsync(cancellationToken))! > 0)
            {
                return false;
            }
        }

        await InsertAsync(connection, user, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return true;
    }

    /// <summary>Changes a user's role, disabled flag, team, or several.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="role">The new role, or <see langword="null"/> to keep it.</param>
    /// <param name="disabled">The new disabled flag, or <see langword="null"/> to keep it.</param>
    /// <param name="team">The new team, an empty string to remove it, or <see langword="null"/> to keep it.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns><see langword="true"/> when the user exists.</returns>
    public async Task<bool> UpdateAsync(
        Guid id,
        VeyraRole? role,
        bool? disabled,
        string? team,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.user_account
            SET role = coalesce($2, role),
                disabled = coalesce($3, disabled),
                team = CASE WHEN $4::text IS NULL THEN team ELSE nullif($4::text, '') END
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Smallint, role is null ? DBNull.Value : (short)role);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Boolean, disabled is null ? DBNull.Value : disabled);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)team ?? DBNull.Value);

        return await command.ExecuteNonQueryAsync(cancellationToken) > 0;
    }

    /// <summary>Finds the person a single sign-on provider knows by its issuer and subject (VEY-13).</summary>
    /// <param name="issuer">The provider's issuer.</param>
    /// <param name="subject">The person's subject at the provider.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The person, or <see langword="null"/> when nobody signed in so before.</returns>
    public async Task<AccessUser?> FindByProviderAsync(
        string issuer,
        string subject,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {Columns} FROM access.user_account u WHERE u.provider_issuer = $1 AND u.provider_subject = $2");
        command.Parameters.AddWithValue(issuer);
        command.Parameters.AddWithValue(subject);

        return await ReadSingleAsync(command, cancellationToken);
    }

    /// <summary>Ties a person to their identity at a single sign-on provider (VEY-13).</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="issuer">The provider's issuer.</param>
    /// <param name="subject">The person's subject at the provider.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> LinkProviderAsync(
        Guid id,
        string issuer,
        string subject,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET provider_issuer = $2, provider_subject = $3 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(issuer);
        command.Parameters.AddWithValue(subject);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Lets a person read the audit trail besides the Admins, or no longer (ADR 0041).</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="auditor">Whether they may read it.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> SetAuditorAsync(Guid id, bool auditor, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET auditor = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(auditor);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Whether a person is tied to a single sign-on identity already.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns><see langword="true"/> when they are.</returns>
    public async Task<bool> HasProviderAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT provider_issuer IS NOT NULL FROM access.user_account WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    /// <summary>Sets the time zone a person sees times in, or clears it so the browser's is used.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="timeZone">An IANA zone name, already checked, or <see langword="null"/>.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> SetTimeZoneAsync(Guid id, string? timeZone, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET time_zone = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)timeZone ?? DBNull.Value);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Sets whether a person's dashboards show the panels that have nothing in the range (ADR 0054).</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="showEmpty">True to show every panel, false to hide the empty ones.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> SetShowEmptyPanelsAsync(Guid id, bool showEmpty, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET show_empty_panels = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(showEmpty);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>When a person last looked at the Overview (ADR 0081).</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The time; null when they never looked or do not exist.</returns>
    public async Task<DateTimeOffset?> GetOverviewSeenAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT overview_seen_at FROM access.user_account WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteScalarAsync(cancellationToken) is DateTime at
            ? new DateTimeOffset(DateTime.SpecifyKind(at, DateTimeKind.Utc))
            : null;
    }

    /// <summary>Marks that a person looked at the Overview now (ADR 0081), by the database's clock.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> MarkOverviewSeenAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET overview_seen_at = now() WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>
    /// Sets whether a list opened from the menu that holds only one item opens that item's page instead (VEY-202).
    /// </summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="open">True to open the only item, false to list it.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>True when the user exists.</returns>
    public async Task<bool> SetOpenOnlyItemAsync(Guid id, bool open, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET open_only_item = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(open);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>Sets the look of the app a person picked, or clears it so the default look is used.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="look">One of the <see cref="Looks"/>, already checked, or <see langword="null"/>.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>Whether the user exists.</returns>
    public async Task<bool> SetLookAsync(Guid id, string? look, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE access.user_account SET look = $2 WHERE id = $1");
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)look ?? DBNull.Value);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    /// <summary>
    /// Counts a failed sign-in, and locks the account when the count reaches the threshold. The count starts again
    /// after a lockout, so the next one needs another full series of failures.
    /// </summary>
    /// <remarks>
    /// One UPDATE counts on the stored value. Attempts at the same moment each read the count before the others wrote
    /// it, so counting in the application let any number of them through as the first failure.
    /// </remarks>
    /// <param name="id">The user's ID.</param>
    /// <param name="threshold">How many failures in a row lock the account.</param>
    /// <param name="lockedUntil">When a lockout this failure starts ends.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns><see langword="true"/> when this failure locked the account.</returns>
    public async Task<bool> RecordFailedSignInAsync(
        Guid id,
        int threshold,
        DateTimeOffset lockedUntil,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.user_account
            SET failed_sign_ins = CASE WHEN failed_sign_ins + 1 >= $2 THEN 0 ELSE failed_sign_ins + 1 END,
                locked_until = CASE WHEN failed_sign_ins + 1 >= $2 THEN $3 ELSE locked_until END
            WHERE id = $1
            RETURNING failed_sign_ins = 0
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(threshold);
        command.Parameters.AddWithValue(lockedUntil);

        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }

    /// <summary>Records a successful sign-in and clears failures and lockout.</summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="signedInAt">The time of the sign-in.</param>
    /// <param name="newPasswordHash">
    /// A stronger hash of the same password, or <see langword="null"/> to keep it.
    /// </param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the sign-in is recorded.</returns>
    public async Task RecordSignInAsync(
        Guid id,
        DateTimeOffset signedInAt,
        string? newPasswordHash,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.user_account
            SET failed_sign_ins = 0,
                locked_until = NULL,
                last_sign_in_at = $2,
                password_hash = coalesce($3, password_hash)
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(signedInAt);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)newPasswordHash ?? DBNull.Value);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Replaces a user's password hash and lifts a lockout, since the wrong attempts were against the old password.
    /// </summary>
    /// <param name="id">The user's ID.</param>
    /// <param name="passwordHash">The new hash.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the hash is stored.</returns>
    public async Task SetPasswordHashAsync(Guid id, string passwordHash, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.user_account
            SET password_hash = $2,
                failed_sign_ins = 0,
                locked_until = NULL
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(passwordHash);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task InsertAsync(
        NpgsqlConnection connection,
        AccessUser user,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO access.user_account
                (id, email, email_normalized, display_name, password_hash, role, disabled, created_at, team)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            """,
            connection);

        command.Parameters.AddWithValue(user.Id);
        command.Parameters.AddWithValue(user.Email.Trim());
        command.Parameters.AddWithValue(AccessUser.Normalize(user.Email));
        command.Parameters.AddWithValue(user.DisplayName);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)user.PasswordHash ?? DBNull.Value);
        command.Parameters.AddWithValue((short)user.Role);
        command.Parameters.AddWithValue(user.Disabled);
        command.Parameters.AddWithValue(user.CreatedAt);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)user.Team ?? DBNull.Value);

        try
        {
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
        catch (PostgresException exception) when (exception.SqlState == _uniqueViolation)
        {
            throw new AccessConflictException("A user with this email address already exists.");
        }
    }

    private static async Task<AccessUser?> ReadSingleAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        var users = await ReadAllAsync(command, cancellationToken);

        return users.Count == 0 ? null : users[0];
    }

    private static async Task<IReadOnlyList<AccessUser>> ReadAllAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var users = new List<AccessUser>();

        while (await reader.ReadAsync(cancellationToken))
        {
            users.Add(ReadUser(reader, 0));
        }

        return users;
    }

    /// <summary>Reads a user from the <see cref="Columns"/> of a row, starting at a column.</summary>
    /// <param name="reader">The reader, on a row.</param>
    /// <param name="first">The column of <c>u.id</c>.</param>
    /// <returns>The user.</returns>
    internal static AccessUser ReadUser(NpgsqlDataReader reader, int first) => new(
        Id: reader.GetGuid(first),
        Email: reader.GetString(first + 1),
        DisplayName: reader.GetString(first + 2),
        Role: (VeyraRole)reader.GetInt16(first + 3),
        Disabled: reader.GetBoolean(first + 4),
        PasswordHash: reader.IsDBNull(first + 5) ? null : reader.GetString(first + 5),
        FailedSignIns: reader.GetInt32(first + 6),
        LockedUntil: reader.IsDBNull(first + 7) ? null : reader.GetFieldValue<DateTimeOffset>(first + 7),
        CreatedAt: reader.GetFieldValue<DateTimeOffset>(first + 8),
        LastSignInAt: reader.IsDBNull(first + 9) ? null : reader.GetFieldValue<DateTimeOffset>(first + 9),
        Team: reader.IsDBNull(first + 10) ? null : reader.GetString(first + 10),
        TimeZone: reader.IsDBNull(first + 11) ? null : reader.GetString(first + 11),
        Look: reader.IsDBNull(first + 12) ? null : reader.GetString(first + 12),
        Auditor: reader.GetBoolean(first + 13),
        ShowEmptyPanels: reader.GetBoolean(first + 14),
        OpenOnlyItem: reader.GetBoolean(first + 15));
}
