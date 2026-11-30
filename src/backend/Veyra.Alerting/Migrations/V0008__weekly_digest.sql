-- The weekly digest (VEY-101, ADR 0037). An email channel opts in; the digest of a week is built once and kept with
-- its words, and each channel that wants it gets a delivery that is sent and retried as alert deliveries are.

ALTER TABLE alerting.channel ADD COLUMN send_digest boolean NOT NULL DEFAULT false;

-- One row per week. The week's end identifies it, so two Veyra instances that build it at once store it once.
CREATE TABLE alerting.digest (
    week_end    timestamptz PRIMARY KEY,
    week_start  timestamptz NOT NULL,
    subject     text        NOT NULL,
    body        text        NOT NULL,
    created_at  timestamptz NOT NULL
);

-- One digest to one channel. The same states as alerting.delivery: 0 = pending, 1 = sent, 2 = failed for good.
CREATE TABLE alerting.digest_delivery (
    id                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    week_end          timestamptz NOT NULL REFERENCES alerting.digest (week_end) ON DELETE CASCADE,
    channel_id        uuid        NOT NULL REFERENCES alerting.channel (id) ON DELETE CASCADE,
    state             smallint    NOT NULL DEFAULT 0 CHECK (state BETWEEN 0 AND 2),
    attempts          integer     NOT NULL DEFAULT 0,
    next_attempt_at   timestamptz NOT NULL,
    last_attempt_at   timestamptz,
    last_error        text,
    sent_at           timestamptz,
    UNIQUE (week_end, channel_id)
);

-- What the sender claims: pending deliveries by when they are due.
CREATE INDEX digest_delivery_due ON alerting.digest_delivery (next_attempt_at) WHERE state = 0;
