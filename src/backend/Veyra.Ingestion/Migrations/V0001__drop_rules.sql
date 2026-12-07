-- Drop rules (ADR 0060 section 7): log lines that match a rule are dropped as they arrive, before the bounded queue,
-- and counted in the data flow. At most 50, tested in order; a line counts towards the first rule it matches.
CREATE TABLE ingestion.drop_rule (
    id         uuid        PRIMARY KEY,
    position   integer     NOT NULL,
    query      text        NOT NULL,
    -- Veyra.Core.LogQueries.LogQueryParser.GrammarVersion, so a rule is read again when the grammar changes.
    grammar    integer     NOT NULL,
    enabled    boolean     NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE UNIQUE INDEX drop_rule_position ON ingestion.drop_rule (position);
