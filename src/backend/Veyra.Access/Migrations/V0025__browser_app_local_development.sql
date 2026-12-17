-- ADR 0087: a front end may run on a developer's machine, on any port of localhost, 127.0.0.1, or [::1], without
-- listing a site; it then lists no site at all until it is put on one.
ALTER TABLE access.browser_app ADD COLUMN allow_local_development boolean NOT NULL DEFAULT false;

ALTER TABLE access.browser_app DROP CONSTRAINT browser_app_origins_check;

ALTER TABLE access.browser_app ADD CONSTRAINT browser_app_origins_check CHECK (
    cardinality(origins) <= 20 AND (cardinality(origins) >= 1 OR allow_local_development));
