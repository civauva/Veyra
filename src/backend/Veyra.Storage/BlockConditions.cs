using System.Globalization;
using System.Text;
using Npgsql;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Storage;

/// <summary>
/// Narrows a read to the blocks a person sees (ADR 0047), in SQL. The block's name is matched first, which the name
/// indexes answer, and then its kind, environment, and name together, so a block seen in one environment never shows
/// in another. Every block of an environment one team sees whole is matched by the environment alone.
/// </summary>
internal static class BlockConditions
{
    private static readonly AlertBlockKind[] _kinds =
        [AlertBlockKind.Service, AlertBlockKind.Host, AlertBlockKind.Database, AlertBlockKind.Container];

    /// <summary>Appends the condition, beginning with <c>AND</c>; nothing when every block is seen.</summary>
    /// <param name="sql">The statement so far, which ends in a <c>WHERE</c> clause.</param>
    /// <param name="command">The command that receives the parameters.</param>
    /// <param name="blocks">The blocks seen, or <see langword="null"/> for every one.</param>
    /// <param name="kind">The SQL of the row's block kind as its number, such as <c>block_kind</c> or <c>1</c>.</param>
    /// <param name="name">The column of the row's block name, such as <c>service_name</c>.</param>
    /// <param name="host">
    /// The column of the host the row came from, which makes it seen with that host too; <see langword="null"/> when a
    /// row belongs to its block only.
    /// </param>
    /// <param name="environment">The column of the row's environment.</param>
    public static void Append(
        StringBuilder sql,
        NpgsqlCommand command,
        VisibleBlocks? blocks,
        string kind,
        string name,
        string? host = null,
        string environment = "environment")
    {
        ArgumentNullException.ThrowIfNull(sql);
        ArgumentNullException.ThrowIfNull(command);

        if (blocks is null)
        {
            return;
        }

        var names = _kinds.SelectMany(blocks.Names).Distinct(StringComparer.Ordinal).ToArray();
        command.Parameters.AddWithValue(names);
        var namesAt = command.Parameters.Count;
        command.Parameters.AddWithValue(blocks.Keys.ToArray());
        var keysAt = command.Parameters.Count;

        sql.Append(
            CultureInfo.InvariantCulture,
            $" AND (({name} = ANY(${namesAt})"
            + $" AND ({kind}::text || ':' || coalesce({environment}, '') || ':' || {name}) = ANY(${keysAt}))");

        if (host is not null)
        {
            command.Parameters.AddWithValue(blocks.Names(AlertBlockKind.Host).ToArray());
            var hostsAt = command.Parameters.Count;
            var hostKind = (int)AlertBlockKind.Host;

            sql.Append(
                CultureInfo.InvariantCulture,
                $" OR ({host} = ANY(${hostsAt})"
                + $" AND ('{hostKind}:' || coalesce({environment}, '') || ':' || {host}) = ANY(${keysAt}))");
        }

        // Every block of an environment a team sees whole, beside the blocks another team lists.
        if (blocks.EveryBlockOf.Count > 0)
        {
            command.Parameters.AddWithValue(blocks.EveryBlockOf.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" OR {environment} = ANY(${command.Parameters.Count})");
        }

        sql.Append(')');
    }
}
