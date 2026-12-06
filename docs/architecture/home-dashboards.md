# Home dashboards

Status: Forecast implemented on log data in v0.1 (see [What v0.1 implements](#what-v01-implements)). City is being
built on the topology's one model ([ADR 0052](../adr/0052-one-model-for-map-and-city.md)) as a variant of Console
([ADR 0053](../adr/0053-city-a-variant-of-console.md)): its read, its frame, and its city home exist; see
[`docs/guides/city.md`](../guides/city.md).
Decision record: [ADR 0007](../adr/0007-home-dashboards-blocks-and-groups.md).

A home dashboard is the first screen a user sees. Veyra offers several, and each user picks one. Every home draws
the same model of **blocks** and **groups**, so the same system has the same state, colour, and name on every home.

```mermaid
flowchart LR
  OTLP[OTLP resources] --> ING[Veyra.Ingestion]
  ING -- resource seen --> CAT[(Block catalog<br/>Veyra.Query)]
  ALR[Veyra.Alerting] -- block health --> SNAP
  CAT --> SNAP[Home snapshot<br/>GET /api/v1/home]
  CFG[Groupings and layout pins] --> CAT
  SNAP --> SHELL[Shell: bar, Needs you pane, drawer]
  SHELL --> F[Forecast visual]
  SHELL --> C[City visual]
```

## Blocks

A block is one monitored thing. Every block has the same fields, and dashboards rely on nothing else.

| Field | Meaning |
| --- | --- |
| `id` | Stable identity derived from resource attributes. See the identity table. |
| `kind` | `service`, `host`, `container`, `k8s-node`, `database`, `queue`, `job`, `cloud-resource`, or `external`. |
| `name` | Display name, for example `payments-gateway`. |
| `environment` | From `deployment.environment.name`, or `deployment.environment` on older SDKs. |
| `signals` | Up to four, each optional: `traffic`, `errors`, `latency`, `saturation`. Each has a value, a unit, and a 4-week baseline for the current hour. |
| `health` | `ok`, `caution`, `warning`, or `unknown`, with a reason, a since time, and the IDs of the alerts that set it. |
| `headline` | The single value to show: the signal behind the worst health, otherwise traffic. |
| `weight` | Size from 1 to 8, computed on the server from traffic on a log scale relative to the environment median. Every dashboard sizes things the same way. |
| `activity` | From 0 to 1: the current signal level relative to the block's own baseline. |
| `links` | IDs of upstream and downstream blocks. They come from traces once traces exist, or from configuration. |

### Identity

Identity uses only standard OpenTelemetry semantic conventions, so applications need no Veyra-specific code.

| Kind | Identity attributes |
| --- | --- |
| service | `deployment.environment.name`, `service.namespace`, `service.name` |
| host | `host.id`, falling back to `host.name` |
| container | `container.name` within its host or pod owner. Short-lived containers roll up into their service. |
| k8s-node | `k8s.cluster.name`, `k8s.node.name` |
| database | `db.system`, `server.address`, `db.namespace` |
| queue | `messaging.system`, `messaging.destination.name` |
| job | `service.name` plus the job name from the span or log attribute the integration documents |
| cloud-resource | `cloud.resource_id` |
| external | `peer.service` or `server.address` seen only as an outbound target |

A rename creates a new block. The catalog supports aliases, so an old block can be merged into a new one and keep
its history and layout position.

### Health

- Health is set only by alert rules in `Veyra.Alerting`. A lit block always has an alert behind it, and that alert
  explains why.
- `warning` means users are affected now. `caution` means something needs attention but users are not affected
  yet.
- `unknown` means no data arrived within the expected interval for that kind. It is drawn as grey or a ghost. It
  is counted separately and never counted as healthy.
- In v0.1, only logs exist. Traffic is the log rate and errors are the error-log rate. Latency and saturation are
  absent, and dashboards must handle absent signals.

## Groupings and groups

A **grouping** is a named way to split all blocks in an environment into groups. Several groupings can exist side
by side, and each dashboard chooses which one it shows.

| Grouping | Source | Example groups |
| --- | --- | --- |
| Layer | Built in, by kind | Edge, Services, Data, Hosts, Kubernetes, Jobs |
| Team | User rules | Payments team, Platform team |
| Journey | User rules | Sign-in, Search, Checkout, Orders, Invoicing |
| Any attribute | One rule per value | `cloud.region`, `service.namespace`, `k8s.namespace.name` |

The rules for groups:

- **One group per block in a grouping.** This is what lets City draw clean districts and Forecast draw one row per
  group.
- **Rules are matched in order, and the first match wins.** A rule matches on kind or on resource attributes, using
  equals, prefix, or a glob. Manual includes and excludes override rules.
- **Nothing disappears.** A block that matches no rule lands in `Ungrouped`, which is always shown.
- **Two levels at most.** A group may contain subgroups, for example a Hosts district with a `web` subgroup. A
  third level is rejected because it no longer reads at first sight.

```json
{
  "id": "journey",
  "name": "Journey",
  "groups": [
    { "id": "checkout", "name": "Checkout", "rules": [{ "attr": "service.namespace", "eq": "checkout" }],
      "include": ["host:web-01", "host:web-02", "external:psp"],
      "subgroups": [{ "id": "checkout-web", "name": "Web tier", "rules": [{ "attr": "host.name", "glob": "web-*" }] }] },
    { "id": "orders", "name": "Orders", "rules": [{ "attr": "service.namespace", "eq": "orders" }] }
  ]
}
```

### Collapsed groups are blocks

Any group can be shown collapsed. A collapsed group obeys the full block contract, so a dashboard needs no special
case for it.

| Block field | Collapsed group value |
| --- | --- |
| `health` | The worst member state. `unknown` only if every member is unknown. |
| `headline` | The worst member and how many members are affected, for example `aks-a-2 · 1 of 4`. |
| `weight` | Computed from the summed traffic of the members. |
| `activity` | The traffic-weighted mean of the members. |
| `links` | The union of member links that leave the group. |

A group can be set to always collapse, for example identical replicas. The shell also collapses groups when a
dashboard has more items than its declared capacity, starting with the largest healthy groups. A collapsed group
that contains a lit member still shows that member's state. Selecting a collapsed group expands it in place.

### Group health beyond worst-of

Worst-of is the only rule a group applies itself. Quorum logic, such as "warning when 2 of 3 replicas are down", is
an alert rule on the group in `Veyra.Alerting`. That keeps every threshold in one place.

## The decent-citizen rules

Every dashboard must obey these rules, and contract tests check them.

1. **Draw or count every block.** If space runs out, collapse groups or show a visible "+N more". Never drop a
   block silently.
2. **Same meaning everywhere.** States, colours, and words are shared: red is warning, amber is caution, and grey
   is unknown.
3. **Data decides the look.** A block looks the way its kind, weight, health, and activity say. There is no styling
   per block inside one dashboard.
4. **Everything can be selected.** Blocks and groups can be selected with mouse and keyboard. The selection is
   shared with the shell, and selecting opens the same detail drawer on every home.
5. **Stable positions.** Nothing reshuffles between refreshes. New blocks are added to the end of their group.
6. **Light and dark themes.** Both work, with WCAG AA contrast for text and state colours.
7. **Every screen size.** The dashboard works on desktop, tablet, and phone, as described in Screen sizes.

## Screen sizes

Every home works on desktop, tablet, and phone. The shell decides the layout, so a dashboard only has to draw its
visual in the space it is given.

| Size | Width | Layout |
| --- | --- | --- |
| Wall | 2400 px wide and 1200 px tall, and larger | Bands fill the screen: the hero and key figures; the estate and the last 30 days of alerts; the last 24 hours as a chart beside the latest alerts and the outlook. Needs you runs the full height. |
| Wide desktop | 1800 px and wider | The estate moves from beside the outlook into a column of its own, between the visual and Needs you. |
| Desktop | 1200 px and wider | The visual and the Needs you pane side by side. |
| Tablet | 768 to 1199 px | The visual on top, the Needs you pane below. |
| Phone | Below 768 px | The Needs you list first, then the visual. |

- **Forecast.** On a phone, the hero, the key metrics, the hourly strip, the estate, and the outlook stack in one
  column.
- **City.** On a phone, the city is a map that can be panned and zoomed. The district list in the pane footer is the
  main way to move around.
- **Touch.** Tapping selects, like a click. Touch targets are at least 44 by 44 px.
- **Sidebar.** Beside every layout sits the sidebar (ADR 0013): labelled from 1600 px, icons from 1024 px, and a
  drawer behind a slim top bar below that.
- **Natural size.** Larger screens show more, never bigger type. A screen as wide as a wall but less tall, such as
  an ultrawide 2560 × 1080, keeps the wide desktop layout, since the bands need the height.

## The shell

The shell is shared by all homes and owns everything that must look the same on each of them.

- **Sidebar** (ADR 0013, replacing the top bar). It holds the environment switcher with the chosen environment's
  condition and error rate, the screens with the open warnings and cautions counted beside Alerts, the settings, and
  the person's menu, where the home choice (Forecast, City) will join the theme. Station stays a separate view.
- **Needs you pane.** Alerts are listed warnings first. Within each severity they are ordered by user impact, which
  means a dependency path to an entry point, and then by age. They are numbered 1 to n, and those numbers are the
  badges a dashboard draws on its visual. The selected alert shows its steps and configured actions. At most nine
  are listed, followed by "+N more".
- **Detail drawer, selection, and refresh.** The snapshot is polled every 15 seconds. The API builds each
  environment's snapshot at most once every 5 seconds and shares it among everyone who asks (ADR 0015), and reads
  its counts from the log counts, so a home answers in well under its 150 ms budget. Streaming updates are a later
  decision.

## The dashboard contract

```ts
interface HomeDashboard {
  id: string;                 // "forecast", "city"
  title: string;
  capacity: number;           // the most items it can draw; the shell collapses groups to fit
  defaultGrouping: string;    // "journey" if defined, otherwise "layer"
  Visual: React.FC<HomeVisualProps>;
  PaneFooter?: React.FC<HomeVisualProps>;
}

interface HomeVisualProps {
  snapshot: HomeSnapshot;     // the same object for every dashboard
  grouping: Grouping;         // the grouping the user chose for this dashboard
  selection: string | null;   // a block or group id, shared with the shell
  onSelect(id: string | null): void;
  theme: "light" | "dark";
}
```

Dashboards are compiled into the frontend and registered in a static list. Each user's choice is a user
preference, and the instance default is set in configuration. The configuration key will be documented in
`deploy/.env.example` once it is implemented.

## The snapshot

`GET /api/v1/home?environment=production` returns one object. Its target size is under 1 MB for 2,000 blocks.

```json
{
  "environment": "production",
  "at": "2026-11-07T07:34:12Z",
  "condition": { "kind": "storm", "over": "group:journey/checkout", "errorRatio": 0.058 },
  "counts": { "warning": 2, "caution": 5, "ok": 31, "unknown": 0 },
  "alerts": [{ "n": 1, "id": "alr-881", "block": "service:production/payments/payments-gateway", "severity": "warning", "summary": "Error rate 5.8%", "since": "2026-11-07T06:58:00Z", "steps": [] }],
  "blocks": [],
  "groupings": [],
  "metrics": [],
  "hourly": { "observed": [], "expected": [] },
  "outlook": []
}
```

## Forecast

The environment is read like a weather report.

| Element | Model |
| --- | --- |
| Condition | `clear` when nothing is lit, `showers` when there are cautions only, `storm` when there is any warning |
| "over Checkout" | The top-level group, in the dashboard's grouping, that holds alert 1 |
| Hero number | The environment error ratio across service blocks |
| Hero sentence | How many alerts need you and how many services are dry; the alerts themselves are told in Needs you |
| Key metrics | Four: errors, p95 latency, ingest rate, and log storage (VEY-26) |
| Hourly strip | The observed error ratio for past hours, then the expected load from the 4-week baseline; no alert notes |
| Estate | Every service and host as a tile lit only by its alerts; a host's tile draws its disk that fills soonest, or else its fullest |
| Outlook | Dated projections for the next 30 days that are not alerts yet: error budget exhaustion, disk full, certificate expiry, storage thresholds |
| Pane footer | How many alerts resolved since yesterday, and the way to the alert history |

**One place per question (VEY-26).** Each question has one answer on the home, so nothing is told twice: Needs you
says what needs you now; the hero whether all is well; the estate what runs; the outlook what is coming that is not
an alert yet; and the Alerts screen, with the wall's chart and month, what happened. The sidebar counts the open
alerts beside Alerts, as it does on every screen.

## City

The environment is drawn as a city. Every element of the picture has one meaning.

| City element | Model |
| --- | --- |
| District | A top-level group in the chosen grouping. Its name is drawn on the ground. |
| Street block inside a district | A subgroup |
| Building | One block, or one collapsed group |
| Building shape | Kind: tower for a service, box with roof units for a host or node, round roof for a database, long hall for a queue, warehouse for a job |
| Collapsed group | A campus on a 2 × 2 footprint with a `×4` label |
| Height | `weight`, from 1 to 8 floors |
| Lit windows | `activity`, measured against the block's own normal for this hour |
| Fire, glow, ghost | Warning, caution, unknown |
| City edge | External dependencies stand outside the city limits, beside the road that leads to them. |
| Streets between districts | Dependency links combined between groups. Moving lights show request rate once traces exist. |
| Red line | The dependency path of the selected alert, from its block to the entry point |
| Numbered badge | The alert's number in the Needs you pane |
| Pane footer | One row per district, with a bar split into fire, glow and calm, and the calm count, for example `10/12` |

The layout is deterministic and stable:

- **Districts.** Districts sit on a grid in the grouping's group order.
- **Lots.** Each district has a rectangle of lots. Members fill the lots by subgroup and then by a stable key, and a
  new block takes the next free lot.
- **Growing districts.** A district grows in fixed steps, so existing lots keep their coordinates.
- **Removed blocks.** A block that sends no data for 7 days frees its lot. Until then it shows as a ghost.
- **Pins.** A user can pin a district or a building to a position, and pins override the automatic layout.
- **Capacity.** City draws about 200 items before the shell collapses groups. Larger estates rely on collapsed
  groups, so a district of 40 identical pods is one campus, not 40 towers.

## What v0.1 implements

v0.1 has only logs, so the Forecast home is built on them. Wherever the design needs data that does not exist
yet, the screen says what it needs instead of showing a made-up number.

- **Blocks.** Every service that logged in the last hour or has an open alert is a block of kind `service`, with
  the identity `service:<environment>/<service.name>`. Every host with an open alert is a block of kind `host`,
  `host:<environment>/<host.name>` (ADR 0012); the alerts of all its disks light it. Services come first, each kind
  ordered by name; first-seen order, weight, activity, links, and `unknown` health follow with the block catalog.
- **Health.** Set by the built-in rules in `Veyra.Alerting`; see [`alerting.md`](alerting.md).
- **Groupings.** Not yet. Every service is in one group, `Services`, and every host in `Hosts`, so the headline reads
  "Storm over Services" or "Showers over Hosts".
- **Snapshot.** `GET /api/v1/home` as documented in [`docs/api/rest.md`](../api/rest.md). Besides the fields above
  it lists the environments with their weather, the alerts resolved in the last 24 hours, and log storage with its
  projection. `blocks` carries no `signals`, `headline`, `weight`, or `activity` yet.
- **Shell.** The sidebar of every screen (VEY-26, ADR 0013) holds the logo, which leads home; the environment
  switcher, with "All environments" and a search field; Home, Logs, Metrics, and Alerts, the open screen tinted in
  its own colour and Alerts counting the open warnings and cautions; Settings for administrators; and the person,
  with their account, the theme, and signing out. The chosen environment is shared: the home, the Alerts screen, the
  Log Explorer, and the Metrics cards all narrow to it (hosts whose metrics name no environment belong to every one).
  The detail drawer and the home choice follow with City.
- **Weather.** The chosen environment's weather lies behind the whole frame, drawn on a canvas: three depths of rain
  with a little wind, more drops on larger screens, and in a storm soft sheet lightning every 9 to 21 seconds, never a
  strobe. It is full on the home and the alert screens; on work screens (Logs, Metrics, Keys, Users, Notifications,
  Account) it keeps to a calm band at the top and their panels let it show through a little. The alert details
  screen paints the alert's own weather. Nothing moves for people who ask for reduced motion, and the animation
  pauses in hidden tabs.
- **Moving between screens.** The navigation links start a view transition: the old screen fades out while the new
  one rises into place in about half a second, and the sidebar and the weather keep their place, so the home blends into
  the next screen. Browsers without view transitions and reduced motion switch at once.
- **Estate (VEY-24, VEY-26).** Every service and host as a tile, lit only by its open alerts, with its records and
  error share of the last five minutes and a link to its logs or metrics; a host's tile draws its disk that fills
  soonest, or else its fullest. Hosts are those with an open alert and those reporting disks. On the standard home it
  sits beside the outlook and lists at most nine services, the alerted first, with "+N more services" leading to the
  Log Explorer; on laptops up to 900 px tall the hero is lower, and lower still up to 760 px, so the home fits
  without scrolling.
- **Large screens (VEY-24).** From 1800 px wide the estate gets a column of its own. From 2400 by 1200 px the wall adds
  the last 24 hours (records an hour with their errors, the six hours ahead as expected load, an hour tinted at the
  thresholds of the built-in error-rate rule; an observed hour opens its logs in Explore), the weather log of the last
  30 days as on the Alerts screen, and the latest alerts. Only the wall reads the alert history, every 30 seconds.
- **Needs you.** Up to nine numbered alerts, each tagged service or host and measured in its rule's unit. An
  error-rate alert offers "Open logs" (its errors in the Log Explorer) and "± 1 minute" (everything the service
  logged around the moment the alert opened); a latency alert the service's metrics; a disk alert the host's
  metrics. Every alert offers "Details" (the alert details screen) and states its rule. Its foot counts the alerts
  resolved since yesterday and leads to the alert history on the Alerts screen.
- **Forecast.** The hero shows the environment error ratio over the last five minutes and says how many alerts need
  you. Key metrics: errors with their records, p95 latency (from `http.server.request.duration`, with the slowest
  service; "Not measured" without it), ingest, and log storage. The hourly strip shows six past hours and the current
  one, then six expected hours learned from up to seven days, instead of four weeks. The outlook projects log storage
  against its budget and up to two disks that fill up within 30 days and have no open alert, from host metrics
  (ADR 0010).
- **Times.** In the person's zone, like every screen (VEY-22), so the home and the Log Explorer always show the
  same clock; the hours of the strip are the zone's hours, and sun or moon follow its day.

## Open questions

- Where user preferences live depends on the authentication design, which is still to come.
- Whether forecasting projections live in `Veyra.Query` or in a separate module. Decide this when the first
  projection is implemented.
- How a user edits groupings: in the UI only, or also as a file that can be checked into a repository.
