using Veyra.Testing;

namespace Veyra.Ingestion.Tests;

/// <summary>Shares one PostgreSQL container among the tests of the drop rules' store.</summary>
[CollectionDefinition(PostgresGroup.Name)]
public sealed class PostgresCollectionDefinition : ICollectionFixture<PostgresFixture>;
