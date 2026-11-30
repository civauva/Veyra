-- Overview layouts (ADR 0046): the tiles of a person's Advanced Overview, with their sizes, in board order, and one
-- default an Admin sets for everyone without a layout of their own. The tiles are checked against the catalogue by
-- the API, not here, so a new tile needs no migration.
CREATE TABLE access.overview_layout (
    -- The person; null for the default row.
    owner_id    uuid        REFERENCES access.user_account (id) ON DELETE CASCADE,
    -- The tiles in board order, such as [{"tile":"figures","size":"full"}], at most 16.
    tiles       jsonb       NOT NULL,
    updated_at  timestamptz NOT NULL
);

-- One layout per person.
CREATE UNIQUE INDEX overview_layout_owner ON access.overview_layout (owner_id) WHERE owner_id IS NOT NULL;

-- One default.
CREATE UNIQUE INDEX overview_layout_default ON access.overview_layout ((true)) WHERE owner_id IS NULL;

-- The default's changes join the settings history, as a subject of their own (5, the Overview).
ALTER TABLE access.setting_change
    DROP CONSTRAINT setting_change_subject_check,
    ADD CONSTRAINT setting_change_subject_check CHECK (subject BETWEEN 1 AND 5);
