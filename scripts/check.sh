#!/usr/bin/env bash
# Runs CI's Backend and Frontend checks here, as .github/workflows/ci.yml runs them, so a push is known to pass before
# it is made. The quick ones first: formatting, then lint and the build, then the tests. With --e2e it also runs the
# end-to-end tests at every size, as CI's End-to-end jobs do; with --frontend or --backend only that half runs.
#
#   bash scripts/check.sh                 # Backend and Frontend, as CI
#   bash scripts/check.sh --e2e           # and the end-to-end tests
#   bash scripts/check.sh --frontend      # only the Frontend job
#
# The Collector configuration jobs (SQL Server, PostgreSQL, Docker, Windows) run in CI only: they need those systems.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
backend=true
frontend=true
e2e=false

for arg in "$@"; do
  case "$arg" in
    --e2e) e2e=true ;;
    --frontend) backend=false ;;
    --backend) frontend=false ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

step() {
  echo
  echo "== $1"
}

# Formatting first: it takes seconds and is what CI most often fails on.
if $frontend; then
  step "Frontend: formatting (prettier --check)"
  (cd "$root/src/frontend" && npm run --silent format:check)
fi

if $backend; then
  step "Backend: restore"
  dotnet restore "$root/src/Veyra.sln" --verbosity quiet

  step "Backend: formatting (dotnet format --verify-no-changes)"
  dotnet format "$root/src/Veyra.sln" --verify-no-changes --no-restore
fi

if $frontend; then
  step "Frontend: lint"
  (cd "$root/src/frontend" && npm run --silent lint)

  step "Frontend: build"
  (cd "$root/src/frontend" && npm run --silent build > /dev/null)

  step "Frontend: tests"
  (cd "$root/src/frontend" && npm test --silent)
fi

if $backend; then
  step "Backend: build (Release, warnings are errors)"
  dotnet build "$root/src/Veyra.sln" --configuration Release --no-restore --nologo --verbosity quiet

  step "Backend: tests (Release)"
  dotnet test "$root/src/Veyra.sln" --configuration Release --no-build --nologo --verbosity quiet
fi

if $e2e; then
  step "End-to-end: every size"
  (cd "$root/src/frontend" && npm run --silent test:e2e)
fi

echo
echo "All of CI's checks that run here passed."
