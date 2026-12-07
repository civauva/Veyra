-- Fewer alert messages (ADR 0064): a channel is told once per incident or of every alert, after a wait per level,
-- with reminders of critical incidents nobody acknowledged. An incident resolves once it has been quiet for a while.

-- How each channel is told. Email channels become per incident with the defaults of a new channel; webhooks stay
-- every alert with no wait, because their receivers parse alert documents.
ALTER TABLE alerting.channel
    ADD COLUMN send_mode smallint NOT NULL DEFAULT 2,
    ADD COLUMN wait_critical_seconds integer NOT NULL DEFAULT 0,
    ADD COLUMN wait_warning_seconds integer NOT NULL DEFAULT 0,
    ADD COLUMN remind_seconds integer NOT NULL DEFAULT 0;

UPDATE alerting.channel
SET send_mode = 1, wait_critical_seconds = 120, wait_warning_seconds = 300, remind_seconds = 14400
WHERE kind = 2;

ALTER TABLE alerting.channel
    ADD CONSTRAINT channel_send_mode_check CHECK (send_mode IN (1, 2)),
    ADD CONSTRAINT channel_wait_critical_seconds_check CHECK (wait_critical_seconds IN (0, 120, 300, 900)),
    ADD CONSTRAINT channel_wait_warning_seconds_check CHECK (wait_warning_seconds IN (0, 120, 300, 900)),
    ADD CONSTRAINT channel_remind_seconds_check CHECK (remind_seconds IN (0, 3600, 14400, 43200, 86400)),
    ADD CONSTRAINT channel_remind_per_incident_check CHECK (send_mode = 1 OR remind_seconds = 0);

COMMENT ON COLUMN alerting.channel.send_mode IS '1 = one message per incident, 2 = every alert (ADR 0064).';
COMMENT ON COLUMN alerting.channel.wait_critical_seconds IS
    'How long a message about a Critical waits before it is sent: 0, 120, 300, or 900.';
COMMENT ON COLUMN alerting.channel.wait_warning_seconds IS
    'How long a message about a Warning waits before it is sent: 0, 120, 300, or 900.';
COMMENT ON COLUMN alerting.channel.remind_seconds IS
    'How often a Critical incident nobody acknowledged is sent again; 0 = never. Per incident channels only.';

-- An incident whose alerts all ended is quiet, and resolves once it has been quiet for long enough. Its subject keeps
-- its first title, so every message of one incident is one email thread.
ALTER TABLE alerting.incident
    ADD COLUMN quiet_since timestamptz,
    ADD COLUMN first_title text;

UPDATE alerting.incident SET first_title = title;

ALTER TABLE alerting.incident
    ALTER COLUMN first_title SET NOT NULL,
    ADD CONSTRAINT incident_quiet_check CHECK (quiet_since IS NULL OR state <> 'resolved');

COMMENT ON COLUMN alerting.incident.quiet_since IS
    'When its last open alert resolved or was ignored; NULL while one is open, and once it resolved.';
COMMENT ON COLUMN alerting.incident.first_title IS 'Its title when it opened: the subject of its email thread.';

-- The sweep finds the quiet incidents whose quiet period ended.
CREATE INDEX incident_quiet ON alerting.incident (quiet_since) WHERE quiet_since IS NOT NULL;

-- A message is about an alert event or about an incident, never both. Skipped messages were not sent because nothing
-- needed them any more.
ALTER TABLE alerting.delivery
    ALTER COLUMN event_id DROP NOT NULL,
    ADD COLUMN incident_id uuid REFERENCES alerting.incident (id) ON DELETE CASCADE,
    ADD COLUMN notice smallint CHECK (notice BETWEEN 1 AND 5),
    ADD COLUMN skip_reason text;

ALTER TABLE alerting.delivery DROP CONSTRAINT delivery_state_check;

ALTER TABLE alerting.delivery
    ADD CONSTRAINT delivery_state_check CHECK (state BETWEEN 0 AND 3),
    ADD CONSTRAINT delivery_about_one_check CHECK (
        (event_id IS NOT NULL AND incident_id IS NULL AND notice IS NULL)
        OR (event_id IS NULL AND incident_id IS NOT NULL AND notice IS NOT NULL)),
    ADD CONSTRAINT delivery_skip_reason_check CHECK ((state = 3) = (skip_reason IS NOT NULL));

COMMENT ON COLUMN alerting.delivery.state IS '0 = pending, 1 = sent, 2 = failed for good, 3 = skipped.';
COMMENT ON COLUMN alerting.delivery.event_id IS 'The alert event it reports; NULL for a message about an incident.';
COMMENT ON COLUMN alerting.delivery.incident_id IS 'The incident it reports; NULL for a message about an alert event.';
COMMENT ON COLUMN alerting.delivery.notice IS
    'For an incident: 1 = opened, 2 = worsened, 3 = reminder, 4 = acknowledged, 5 = resolved.';
COMMENT ON COLUMN alerting.delivery.skip_reason IS
    'Why a skipped message was not sent: resolved within the wait, acknowledged, or resolved.';
COMMENT ON COLUMN alerting.delivery.next_attempt_at IS
    'When the dispatcher may try next: the due time after the wait, then each retry. A lease while a try runs.';

-- A channel hears at most once that an incident opened, and once that it resolved.
CREATE UNIQUE INDEX delivery_incident_once ON alerting.delivery (incident_id, channel_id, notice)
    WHERE notice IN (1, 5);

-- The messages of one incident to one channel, for queueing, the reminder sweep, and the incident's screen.
CREATE INDEX delivery_incident ON alerting.delivery (incident_id, channel_id, notice) WHERE incident_id IS NOT NULL;
