# 0053. City, a variant of Console

Date: 2026-12-01
Status: Accepted; adds to [0021](0021-looks.md); its drop-down menus superseded by [0058](0058-navigation-by-things-and-areas.md)

## Context

ADR 0021 makes each look its own folder under `src/looks/`. A look never imports another look, so looks share only
features, UI pieces, and `app/`.

City is the third look (VEY-151). The owner wants it to lean on Console, not on Forecast:

- its type and shapes are Console's;
- its screens should be Console's rich ones.

Console's screens and top-bar controls live in `src/looks/console/`, laid out again for Console under ADR 0029:

- the screens: Logs, Traces, Metrics, SQL Server, Jobs, Incidents, Issues, Alerts, Integrations, and Settings
- the controls: environment, search, time range, refresh, help, and account

A City in its own folder would either get the registry's plainer screens, or need all of these moved to a shared
layer first, a refactor of every Console screen. The owner chose the third way (VEY-153).

## Decision

- **City is a variant of Console.** It lives in `src/looks/console/city/` and is a look of its own, `city`, with its
  own:
  - shell
  - menu
  - home
  - stylesheet
  - name on the server
- **It shares Console's screens and controls** by importing them inside the Console folder, which the boundary check
  already allows, since the folder is one look layer.
- **Its frame:**
  - On desktops from 1440 pixels, one top bar holds the brand, the city, and Observe, Resources, Respond, and Manage
    as drop-down menus, then Console's controls. Manage ends with whether Veyra answers and its version.
  - Below 1440 pixels the bar has room only for the controls, so a menu button opens Console's sidebar as a drawer,
    with City's menu.
- **The skyline band** under the top bar, on every screen but the city, shows the city from the street. It comes from
  the City read (ADR 0052), with how many blocks are on fire, glowing, and calm, and it leads to the city.
- **Colours:**
  - Console's tokens and shared-control rules apply to both looks: their selectors name `data-look="console"` and
    `data-look="city"`.
  - City adds only the city's colours: day in the light theme, night in the dark one.
- **Its home** is the city (City 3). Until it is built, City's home is Console's Overview.
- **Choosing it:** `city` joins the looks on the server (`Looks.All`), so a person may pick it on Account and an Admin
  may make it the default.

## Alternatives considered

- **A look folder of its own, with Console's controls and screens moved to a shared layer.** This is the cleanest
  separation, but it rewrites every Console screen and its stylesheet before City shows anything. If a third look
  ever needs Console's screens, that move is still open.
- **A look folder of its own on the registry's screens.** This is the least work, but City's screens would be poorer
  than Console's, against the owner's wish.

## Consequences

- A change to a Console screen changes City too, which is intended.
- Console's stylesheet carries City's selector beside its own. City's stylesheet styles only City's frame and colours.
- The boundary and CSS-owner checks are unchanged: City is inside Console's folder, so it is one owner with it.
