-- Teams decide what each person sees and may open (VEY-134, ADR 0047). A person gets the most any of their teams
-- allows, capped by their role; Admins have everything.
CREATE TABLE access.team (
    id                   uuid        PRIMARY KEY,
    name                 text        NOT NULL,
    description          text,
    -- Everyone (today's access): can be changed, not deleted.
    built_in             boolean     NOT NULL DEFAULT false,
    -- The level in each area by its name, such as {"logs": "view", "alerts": "edit"}; an area left out is none.
    areas                jsonb       NOT NULL DEFAULT '{}'::jsonb,
    simple_only          boolean     NOT NULL DEFAULT false,
    show_sql_text        boolean     NOT NULL DEFAULT false,
    show_log_bodies      boolean     NOT NULL DEFAULT false,
    show_request_details boolean     NOT NULL DEFAULT false,
    -- NULL sees every environment, or every block; a list sees only those. A block is a topology ID, or "system:"
    -- and a system's ID from the topology catalog.
    environments         text[],
    blocks               text[],
    -- The single sign-on group whose members the team follows, as the provider names it in the groups claim.
    sso_group            text,
    updated_at           timestamptz NOT NULL
);

CREATE UNIQUE INDEX team_name ON access.team (lower(name));
CREATE UNIQUE INDEX team_sso_group ON access.team (sso_group) WHERE sso_group IS NOT NULL;

-- Who is in which team. from_group marks membership the single sign-on group gave, which the next sign-in may take
-- away; people added by hand stay until an Admin removes them.
CREATE TABLE access.team_member (
    team_id    uuid        NOT NULL REFERENCES access.team (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES access.user_account (id) ON DELETE CASCADE,
    from_group boolean     NOT NULL DEFAULT false,
    added_at   timestamptz NOT NULL,
    PRIMARY KEY (team_id, user_id)
);

CREATE INDEX team_member_user ON access.team_member (user_id);

-- Nobody's access changes with the upgrade: everyone already here keeps what their role gave them, in one team with
-- every environment and block and the monitoring areas; Integrations, Settings, Users, and the audit trail stay with
-- the Admins, as before, and so does editing the topology (ADR 0046).
INSERT INTO access.team (
    id, name, description, built_in, areas,
    show_sql_text, show_log_bodies, show_request_details, environments, blocks, updated_at)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'Everyone (today''s access)',
    'Access as before teams: every environment and block, the monitoring areas as the role allows.',
    true,
    '{"overview": "edit", "logs": "edit", "traces": "edit", "metrics": "edit", "databases": "edit", "jobs": "edit",
      "alerts": "edit", "issues": "edit", "topology": "view", "data-flow": "view"}'::jsonb,
    true, true, true, NULL, NULL, now());

INSERT INTO access.team_member (team_id, user_id, from_group, added_at)
SELECT '00000000-0000-0000-0000-000000000001', id, false, now()
FROM access.user_account;
