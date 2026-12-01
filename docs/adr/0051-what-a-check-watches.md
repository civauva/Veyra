# 0051. What a check watches: a service or a host, and one meaning for "service"

Date: 2026-12-01
Status: Accepted; adds to [0049](0049-uptime-checks.md)

## Context

ADR 0049 put the uptime checks on a screen of their own, Uptime, in the Resources group beside Services. The owner found
the two confusing: "same things, different places" (VEY-150).

- **Nothing joined a check to what it checks.** A check of the shop's health page and the `shop-web` service it tests
  lived on two pages that never named each other. The only link was a dependency an Admin drew on Settings → Topology,
  and only for a check shown on the map. Neither page showed it.
- **"Service" meant two things.** Resources → Services lists what sends telemetry, each by its OpenTelemetry
  `service.name`. The check editor offered "Windows service" and then asked for a "Service", "as Services lists it",
  which meant the Windows Services console.
- **"Uptime" read as another list of things**, not as tests of them.

The owner decided:

- A check names what it watches, **chosen on the check** by whoever adds it.
- **"Service" keeps its meaning** of something that sends telemetry, and the Windows kind is renamed. Renaming Services
  to Applications was weighed and dropped: "service" is OpenTelemetry's own word (`OTEL_SERVICE_NAME`), a service is
  not always an application, and Veyra already calls browser apps "apps" (ADR 0038).

## Decision

### A check watches a service, a host, or nothing

- **What it holds.** A check has an optional `watches`: a kind, `service` or `host`, and a name. A service is named by
  its `service.name`, in the check's environment; a host by its name. Names compare in any case. Any name may be given,
  so a check can be added before its service sends anything.
- **A Windows service** always watches the host it runs on. The server sets it, whatever was sent, and the migration
  sets it for the checks that exist.
- **Stored** in two columns of `uptime.uptime_check`, with an index for the reads below.
- **Read.** `GET /api/v1/uptime/checks?watches=service:shop-web` lists the checks that watch one service or host,
  within the person's scope, as the list always is. A check in the API carries `watches`, or `null`.
- **Editing.** The check editor has a **Watches** field: Nothing, A service, or A host, with the name suggested from the
  services and hosts Veyra has seen, searched on the server. A Windows service says it watches its host.
- **Changing what a check watches** keeps its state and history. Its failures in a row start again, as with any change
  to a check.

### Where the link shows

- **A service's page and a host's page** list the checks that watch them, as the Uptime list shows a check, each
  opening its check, in the Simple and the Advanced view. With none, an Editor is offered a check already watching it;
  the editor opens on Uptime checks from `?add=service:shop-web`. People whose teams do not open the Uptime area see
  nothing of it, and nothing is asked for.
- **A check's page** says what it watches and links to it, keeping the time range.
- **The Uptime list** says what each check watches.
- **The topology map** draws a dashed line, `watches`, from a check shown on the map to the service it watches, when
  that service is on the map. Like a dependency, it counts for the blast radius and the suspects. It does not move the
  service out of the entry column, since a check is not a caller. A check that watches a host sits in that host's frame,
  as a Windows service always did. A dependency drawn by hand on Settings → Topology still works as before.

### One meaning for "service"

- **Services** is what sends telemetry. Its lead says so, and that a service's page shows its uptime checks.
- **The Windows kind** is **Windows service on a host**. Its field is **Windows service name**, "as the Windows
  Services console lists it". On the map its block is a **Windows service check**.
- **Uptime** becomes **Uptime checks** in the menu, the screen's heading, and the trails. Its lead says the checks are
  tests Veyra runs from outside, and that each can name the service or host it watches.

## Alternatives considered

- **Only the topology connections.** They exist already, but only Admins draw them, only for checks on the map, and on
  another screen. People who add a check know what it checks.
- **Inferring what a check watches** from its address, such as `shop-web` from `https://shop-web.example.com`. Names
  rarely line up, and a wrong guess puts a check on the wrong service's page.
- **Moving the checks into the Services list.** A check is not a service and often has none behind it: a router, a
  DNS name, a site someone else runs.
- **Renaming Services to Applications.** It clashes with browser apps and with OpenTelemetry's own word, and touches
  every screen, alert, rule text, and document.

## Consequences

- A service's or host's page asks for its checks once per refresh, as an index lookup.
- A check in the API carries `watches`; a client that leaves it out of a `PUT` clears it, as with every other field of
  the check.
- The map has a fourth kind of line it draws by itself, beside calls, runs on, and reads.
