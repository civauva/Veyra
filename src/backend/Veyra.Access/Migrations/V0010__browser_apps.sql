-- Web apps that send from the browser (ADR 0038). Each has one send key, stored as its SHA-256 hash only; Veyra writes
-- the app's telemetry as its service and environment, whatever the browser says.
CREATE TABLE access.browser_app (
    id                          uuid        PRIMARY KEY,
    name                        text        NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    service                     text        NOT NULL CHECK (length(service) BETWEEN 1 AND 200),
    environment                 text        NOT NULL CHECK (length(environment) BETWEEN 1 AND 100),
    -- Lower-case origins, such as https://app.example.com, that the app's requests may come from.
    origins                     text[]      NOT NULL CHECK (cardinality(origins) BETWEEN 1 AND 20),
    visitor_records_per_minute  integer     NOT NULL CHECK (visitor_records_per_minute BETWEEN 1 AND 100000),
    app_records_per_minute      integer     NOT NULL CHECK (app_records_per_minute BETWEEN 1 AND 1000000),
    -- "vbk_" plus the first eight characters of the random part, so people can tell keys apart.
    display_prefix              text        NOT NULL,
    key_hash                    bytea       NOT NULL UNIQUE,
    created_by                  uuid        NOT NULL REFERENCES access.user_account (id),
    created_at                  timestamptz NOT NULL,
    key_replaced_at             timestamptz,
    last_used_at                timestamptz,
    UNIQUE (service, environment)
);
