-- Who hears an alert (ADR 0065): a channel is for everyone or one team, may take only some areas, and may have quiet
-- hours. A person's own messages are a personal channel, an email channel they own, about what they follow.
--
-- Teams and people belong to the Access module, which owns its schema, so there are no foreign keys to them: a channel
-- whose team is gone hears nothing until an Admin fixes it, and a person's channel and follows are deleted once their
-- account is gone.

ALTER TABLE alerting.channel
    ADD COLUMN team_id uuid,
    ADD COLUMN owner_user_id uuid,
    ADD COLUMN areas text[],
    ADD COLUMN quiet_from time,
    ADD COLUMN quiet_until time,
    ADD COLUMN quiet_time_zone text,
    ADD COLUMN quiet_weekends boolean NOT NULL DEFAULT false,
    ADD COLUMN only_followed boolean NOT NULL DEFAULT false;

ALTER TABLE alerting.channel
    ADD CONSTRAINT channel_team_or_owner_check CHECK (team_id IS NULL OR owner_user_id IS NULL),
    ADD CONSTRAINT channel_quiet_check CHECK ((quiet_from IS NULL) = (quiet_until IS NULL)),
    ADD CONSTRAINT channel_owned_is_email_check CHECK (owner_user_id IS NULL OR kind = 2),
    ADD CONSTRAINT channel_only_followed_check CHECK (owner_user_id IS NOT NULL OR NOT only_followed),
    -- A shared channel names the zone of its quiet hours; a personal channel reads them in its owner's.
    ADD CONSTRAINT channel_quiet_time_zone_check CHECK (
        owner_user_id IS NOT NULL OR quiet_from IS NULL OR quiet_time_zone IS NOT NULL);

COMMENT ON COLUMN alerting.channel.team_id IS
    'The team whose things it hears, and whose view its messages name (ADR 0065); NULL = everyone.';
COMMENT ON COLUMN alerting.channel.owner_user_id IS
    'The person whose own channel it is (My notifications); NULL = a shared channel on the Notifications screen.';
COMMENT ON COLUMN alerting.channel.areas IS
    'The areas it hears: Services, Databases, Hosts, Containers, Uptime, Jobs, Veyra; NULL = all.';
COMMENT ON COLUMN alerting.channel.quiet_from IS 'When its quiet hours begin, local time; NULL = no quiet hours.';
COMMENT ON COLUMN alerting.channel.quiet_until IS 'When its quiet hours end, local time; before quiet_from = overnight.';
COMMENT ON COLUMN alerting.channel.quiet_time_zone IS
    'The IANA zone of its quiet hours; NULL for a personal channel, which uses its owner''s zone, or UTC.';
COMMENT ON COLUMN alerting.channel.quiet_weekends IS 'Whether Saturday and Sunday are quiet all day too.';
COMMENT ON COLUMN alerting.channel.only_followed IS
    'For a personal channel: only things its owner follows (true), or everything they see (false).';

-- Shared channels keep unique names; personal channels are named after their owner and are not listed.
DROP INDEX alerting.channel_name;
CREATE UNIQUE INDEX channel_name ON alerting.channel (lower(name)) WHERE owner_user_id IS NULL;

-- One personal channel per person.
CREATE UNIQUE INDEX channel_owner ON alerting.channel (owner_user_id) WHERE owner_user_id IS NOT NULL;

-- What people follow (ADR 0065): a service, host, database server, container, or uptime check, as alerts name them.
CREATE TABLE alerting.follow (
    user_id      uuid        NOT NULL,
    block_kind   text        NOT NULL CHECK (block_kind IN ('service', 'host', 'database', 'container', 'check')),
    -- Empty for a block whose telemetry names no environment, as alerts store it NULL.
    environment  text        NOT NULL,
    block_name   text        NOT NULL,
    created_at   timestamptz NOT NULL,
    PRIMARY KEY (user_id, block_kind, environment, block_name)
);

COMMENT ON TABLE alerting.follow IS 'The things each person follows, for their own messages (ADR 0065).';
COMMENT ON COLUMN alerting.follow.user_id IS 'The person, an access.user_account ID; no foreign key across modules.';
COMMENT ON COLUMN alerting.follow.environment IS 'The block''s environment; empty when it names none.';

-- Who follows a block, for its row's Follow button and for cleaning up after a block.
CREATE INDEX follow_block ON alerting.follow (block_kind, environment, block_name);
