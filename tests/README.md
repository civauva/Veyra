# Tests

Mirrors `src/backend`: one test project per module, named `<Project>.Tests`.

- Unit tests: xUnit, no external services.
- Integration tests: Testcontainers for PostgreSQL; run against the real schema and migrations. The alert email
  tests send to a Testcontainers Mailpit server (`axllent/mailpit`), a real SMTP server whose API shows what it
  received.
- Tests run on busy machines, beside other test runs. A test that checks an answer never depends on how fast it
  comes: `VeyraApiFactory` gives the search groups a minute instead of their 150 ms, so none answers partial. A test
  that checks a time budget times its read several times and compares the fastest, because a slow plan is slow every
  time and a busy machine is not.
- Frontend tests live next to the components in `src/frontend`.
- `Veyra.Testing` holds shared test infrastructure: the PostgreSQL container fixture, which also applies real
  migrations to throwaway databases.
