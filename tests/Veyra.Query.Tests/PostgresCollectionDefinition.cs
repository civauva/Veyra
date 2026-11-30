using Veyra.Testing;

namespace Veyra.Query.Tests;

/// <summary>Shares one PostgreSQL container across the tests of this project that need a database.</summary>
[CollectionDefinition(PostgresGroup.Name)]
public sealed class PostgresCollectionDefinition : ICollectionFixture<PostgresFixture>;
