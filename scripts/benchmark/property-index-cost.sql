-- What indexed log properties cost the writer (ADR 0060, section 4): writes 200,000 lines in batches of 1,000 into a
-- daily partition of storage.log_record with all its own indexes, three times each with no property indexed, one
-- number, one text, and ten (five of each), and prints the median time and lines a second of each.
--
-- It measures the table alone, not the whole write path, so it shows what the indexes add to storing a line. Run it on
-- an empty PostgreSQL with the storage schema, never on an installation that holds data:
--
--   docker run -d --rm --name veyra-index-cost -e POSTGRES_USER=veyra -e POSTGRES_PASSWORD=... postgres:18-alpine
--   { echo "CREATE SCHEMA storage;"; cat src/backend/Veyra.Storage/Migrations/V*.sql; } \
--     | docker exec -i veyra-index-cost psql -U veyra -d veyra -v ON_ERROR_STOP=1 -q
--   docker exec -i veyra-index-cost psql -U veyra -d veyra -v ON_ERROR_STOP=1 \
--     < scripts/benchmark/property-index-cost.sql
--   docker stop veyra-index-cost
--
-- On 2026-12-06, on a developer's machine, the medians were 5.6 to 5.8 s with no property indexed, 5.9 s with one
-- number, 5.3 s with one text (within the noise of the runs), and 11.4 s with ten: each property adds about 5 to 10%
-- to storing a line, and ten double it.

SET client_min_messages = warning;
CREATE TABLE storage.log_record_20261201 PARTITION OF storage.log_record
    FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2026-12-02 00:00:00+00');
CREATE TABLE cost (config text, run int, ms numeric);

CREATE PROCEDURE write_batches(batches int) LANGUAGE plpgsql AS $$
BEGIN
  FOR b IN 1..batches LOOP
    INSERT INTO storage.log_record (timestamp, observed_at, severity, body, service_name, environment, attributes,
                                    resource_attributes)
    SELECT t, t, 3,
           format('GET /orders/%s 200 in %s ms', g, (random() * 400)::int),
           (ARRAY['checkout-web','orders-api','payments-gateway','search'])[1 + (g % 4)],
           'production',
           jsonb_build_object(
             'http.route', (ARRAY['/checkout/confirm','/orders/{id}','/products','/pay','/search'])[1 + (g % 5)],
             'http.request.method', 'GET',
             'http.response.status_code', (ARRAY['200','200','200','404','500'])[1 + (g % 5)],
             'Elapsed', (random() * 3000)::int::text,
             'Tenant', 'tenant-' || (g % 400),
             'p0', (g % 97)::text, 'p1', 'v' || (g % 89), 'p2', (g % 83)::text, 'p3', 'v' || (g % 79),
             'p4', (g % 73)::text, 'p5', 'v' || (g % 71), 'p6', (g % 67)::text, 'p7', 'v' || (g % 61)),
           '{"service.name":"x"}'::jsonb
    FROM generate_series(1, 1000) AS g,
         LATERAL (SELECT timestamptz '2026-12-01 10:00:00+00' + (g || ' ms')::interval AS t) AS s;
    COMMIT;
  END LOOP;
END $$;

CREATE PROCEDURE measure(config text, numbers int, texts int) LANGUAGE plpgsql AS $$
DECLARE started timestamptz; i int;
BEGIN
  FOR run IN 1..3 LOOP
    TRUNCATE storage.log_record_20261201;
    FOR i IN 0..9 LOOP
      EXECUTE format('DROP INDEX IF EXISTS storage.cost_n%s', i);
      EXECUTE format('DROP INDEX IF EXISTS storage.cost_t%s', i);
    END LOOP;
    FOR i IN 0..numbers - 1 LOOP
      EXECUTE format('CREATE INDEX cost_n%s ON storage.log_record_20261201 '
                     || '(storage.as_number(attributes ->> %L), timestamp)',
                     i, CASE WHEN i = 0 THEN 'Elapsed' ELSE 'p' || (i * 2 - 2) END);
    END LOOP;
    FOR i IN 0..texts - 1 LOOP
      EXECUTE format('CREATE INDEX cost_t%s ON storage.log_record_20261201 '
                     || '((substr(attributes ->> %L, 1, 200) COLLATE "C"), timestamp)',
                     i, CASE WHEN i = 0 THEN 'Tenant' ELSE 'p' || (i * 2 - 1) END);
    END LOOP;
    COMMIT;
    started := clock_timestamp();
    CALL write_batches(200);
    INSERT INTO cost VALUES (config, run, extract(epoch FROM clock_timestamp() - started) * 1000);
    COMMIT;
  END LOOP;
END $$;

CALL write_batches(20);
CALL measure('none', 0, 0);
CALL measure('one number', 1, 0);
CALL measure('one text', 0, 1);
CALL measure('ten', 5, 5);
CALL measure('none again', 0, 0);

SELECT config, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ms)) AS median_ms,
       round(200000 / (percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) / 1000)) AS lines_per_second
FROM cost GROUP BY config ORDER BY min(ctid);
