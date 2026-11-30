-- Code sources (ADR 0034): the repository of a service, so the inspector can show the code a stack frame points at.
-- The access token is encrypted with ASP.NET Data Protection before it is stored, and the API never returns it.
CREATE TABLE query.code_source (
    id                 uuid        PRIMARY KEY,
    -- The service as it names itself in its telemetry, such as 'shop-api'.
    service_name       text        NOT NULL,
    -- 'GitHub', 'GitLab', 'AzureDevOps', or 'Bitbucket'.
    provider           text        NOT NULL,
    -- The provider's own server, or NULL for its cloud.
    server_url         text,
    repository         text        NOT NULL,
    branch             text        NOT NULL,
    -- The build machine's folder that traces put in front of the repository's paths, such as 'D:\Build\'.
    trace_prefix       text        NOT NULL DEFAULT '',
    -- The folder in the repository the traces' paths start in, such as 'src/main/java'.
    repository_folder  text        NOT NULL DEFAULT '',
    token_protected    text,
    created_at         timestamptz NOT NULL,
    updated_at         timestamptz NOT NULL
);

-- One code source a service, found by the service's name as a record spells it, ignoring case.
CREATE UNIQUE INDEX code_source_service ON query.code_source (lower(service_name));
