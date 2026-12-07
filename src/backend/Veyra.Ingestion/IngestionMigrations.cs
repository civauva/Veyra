using Veyra.Core.Schema;

namespace Veyra.Ingestion;

/// <summary>
/// The schema scripts of the Ingestion module, embedded from its <c>Migrations</c> folder: the drop rules (ADR 0060
/// section 7). The module owns the <c>ingestion</c> schema.
/// </summary>
internal sealed class IngestionMigrations : ISchemaMigrationSource
{
    /// <summary>The module's name and its schema.</summary>
    public const string Module = "ingestion";

    /// <inheritdoc/>
    public IReadOnlyList<SchemaMigration> GetMigrations() =>
        SchemaMigrationScripts.FromAssembly(typeof(IngestionMigrations).Assembly, Module);
}
