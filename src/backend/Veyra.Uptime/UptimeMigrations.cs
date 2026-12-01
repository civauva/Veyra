using Veyra.Core.Schema;

namespace Veyra.Uptime;

/// <summary>
/// The schema scripts of the Uptime module, embedded from its <c>Migrations</c> folder. They create and change the
/// <c>uptime</c> schema.
/// </summary>
internal sealed class UptimeMigrations : ISchemaMigrationSource
{
    /// <summary>The module name, which is also the PostgreSQL schema name.</summary>
    public const string Module = "uptime";

    /// <summary>Returns the embedded scripts, ordered by version.</summary>
    /// <returns>The Uptime module's migrations.</returns>
    public IReadOnlyList<SchemaMigration> GetMigrations() =>
        SchemaMigrationScripts.FromAssembly(typeof(UptimeMigrations).Assembly, Module);
}
