using Veyra.Core.Schema;

namespace Veyra.Mcp;

/// <summary>The MCP module's schema scripts, applied by the Storage module at startup.</summary>
internal sealed class McpMigrations : ISchemaMigrationSource
{
    /// <summary>The module's name in the migration history.</summary>
    public const string Module = "mcp";

    /// <inheritdoc />
    public IReadOnlyList<SchemaMigration> GetMigrations() =>
        SchemaMigrationScripts.FromAssembly(typeof(McpMigrations).Assembly, Module);
}
