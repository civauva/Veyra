-- A route's requests (ADR 0058) are a service's server spans of one route, newest first. Through the service's time
-- index (V0006) every span of the service in the window is read to find them, so a route the service rarely answers,
-- over a month, walks all of the service's spans. This index reaches them by service and route, newest first, and holds
-- server spans only, so other spans never touch it. The route is spelled as the read spells it: a request without one
-- is "(none)", as the routes of a service are (ADR 0035).
CREATE INDEX span_server_route
    ON storage.span (service_name, (coalesce(attributes ->> 'http.route', '(none)')), start_time DESC)
    WHERE kind = 2;
