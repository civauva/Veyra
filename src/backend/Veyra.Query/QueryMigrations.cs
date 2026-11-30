using Veyra.Core.Schema;

namespace Veyra.Query;

/// <summary>
/// The schema scripts of the Query module, embedded from its <c>Migrations</c> folder. They create and change the
/// <c>query</c> schema, which holds what people set up for reading telemetry, such as code sources (ADR 0034).
/// </summary>
internal sealed class QueryMigrations : ISchemaMigrationSource
{
    /// <summary>The module name, which is also the PostgreSQL schema name.</summary>
    public const string Module = "query";

    /// <summary>Returns the embedded scripts, ordered by version.</summary>
    /// <returns>The Query module's migrations.</returns>
    public IReadOnlyList<SchemaMigration> GetMigrations() =>
        SchemaMigrationScripts.FromAssembly(typeof(QueryMigrations).Assembly, Module);
}
