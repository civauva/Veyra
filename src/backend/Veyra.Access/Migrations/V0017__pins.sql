-- Pins (ADR 0058): the things a person pinned to the menu, at most 10, in the order pinned. A thing is its ID,
-- kind:environment:name, checked by the API, not here, so a new kind needs no migration. A pin of a thing that is gone
-- stays until its person unpins it.
CREATE TABLE access.pin (
    owner_id    uuid        NOT NULL REFERENCES access.user_account (id) ON DELETE CASCADE,
    thing       text        NOT NULL,
    -- The order pinned: one more than the person's last pin when it was pinned. Unpinning leaves a gap.
    position    int         NOT NULL,
    pinned_at   timestamptz NOT NULL,
    PRIMARY KEY (owner_id, thing)
);
