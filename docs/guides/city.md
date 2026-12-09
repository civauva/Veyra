# The City look

City is the third look of Veyra, next to Console and Forecast
([ADR 0053](../adr/0053-city-a-variant-of-console.md)). It shows every system of the estate as a building, in
districts, with the calls between them running along the streets. Behind the city are Console's screens.

Pick it under **Account → Look**, where each look shows a small picture of its home. An Admin may make it the default
under **Settings → Appearance**.

## The frame

- **On a wide desktop** (1440 pixels and wider), one top bar holds:
  - **City**, the home;
  - **Inventory**, **Pinned**, **Explore**, and **Settings** as menus, the parts of Console's menu
    ([ADR 0058](../adr/0058-navigation-by-things-and-areas.md), see [Finding your way around](navigation.md));
  - Console's controls: environment, search, time range, refresh, Live, Simple or Advanced, alerts, help, and you.

  The last menu ends with whether Veyra answers and its version, which opens what is new. While alerts are open,
  their red and amber counts show beside **City**.
- **On smaller screens**, the menu button opens the same menu as a drawer.
- **The skyline** runs under the bar on every screen but the city itself. It shows the city from the street and how
  many systems are on fire, glowing, and calm. Click it to go back to the city.

## Reading the city

The city is drawn from the same model as the dependency map
([ADR 0052](../adr/0052-one-model-for-map-and-city.md)). It groups and connects things the same way the map does, and
it stands as the map stands ([ADR 0073](../adr/0073-one-arrangement-for-map-and-city.md)): a district lies where the
map's frame is, as large, and a building stands where the map's card is. Move one in either picture and the other
follows. The map's **Layout** holds for the city too ([ADR 0074](../adr/0074-map-layout-modes.md)): a fixed map
builds nothing new, and on one that allows new blocks a new building takes a free lot.

| What you see | What it means |
| --- | --- |
| A district | One system, host, or environment: the same grouping as the map, chosen in Advanced, with a road round it |
| A building's shape | Its kind: a tower for a service, a drum for a database, a low block for a host, a mast for an uptime check, a kiosk for a Veyra agent |
| Outside | Blocks outside the estate, such as a payment provider: beyond the city limits when that district lies past the rest |
| Height | Calls per second |
| Lit windows | How busy it is, against the busiest block |
| Fire | A critical alert is open on it |
| Glow | A warning is open on it |
| Moving lights on a street | Calls between two districts, red where they fail |
| A numbered badge | The alert's number in Needs you |
| The red line | The way of the chosen alert, from the users to its cause |

- **The pointer, or the Tab key,** on a building shows its calls, errors, p95, and open alerts.
- **A click, or Enter,** opens its drawer, which shows:
  - what it depends on and what calls it;
  - what would break if it failed;
  - **Watch it**: follow it, add an uptime check, or alert on its logs, as you may
    ([ADR 0068](../adr/0068-where-blocks-run.md));
  - the way to its own screen.

  Escape closes the drawer.
- **A district's name** on the ground, clicked or reached with Tab and Enter, opens the district's drawer: how many
  of its blocks are on fire, glowing, and calm, its blocks (each opens its own drawer), and what breaks if it fails;
  for a host, Follow, Add uptime check, and its screen. In edit mode it selects the district to edit, as the map's
  frame heading does.
- **The city opens fitted to its box.** Zoom with the buttons, Ctrl or ⌘ with the wheel, a pinch, or + and − from
  the keyboard. Drag to move it.
- **On a phone** it opens at full size on the building of the first alert, under Needs you.

## Editing the city

Admins edit the city in the Advanced view on a desktop, with the dependency map's own tools. Both edit the one
catalog, and one Save applies the change for everyone, in the map and in the city.

1. Choose **Edit** above the city.
2. Arrange it:
   - **Drag a building** where it belongs in its district, or focus it and press the arrow keys.
   - **Drag a district's name** to move the district with its buildings, or focus the name and press the arrow keys.
   - **Drag the diamond at a district's front corner** to resize it, or hold Alt with the arrow keys on its name. A
     district is never smaller than its buildings.
   - **Double-click a district's name** to rename it: a system's name, a host's display name, or a name of its own for
     an environment.
   - **Put back** returns the selected buildings to their district's columns, and **Arrange** lays the grouping out
     again, as on the map.
3. Choose a building to put it in a system, mark how critical it is, or hide it. With **Connect**, choose the building
   that depends, then the one it depends on, to declare a dependency telemetry cannot see.
4. **Save** writes the change for everyone, in the city and on the map. **Cancel** drops every change, and **Undo**
   and **Redo** step through them.

The first move places every district and building where it stands, so nothing else moves. A new block later takes a
free place in its district, and a new district stands below the rest. A ghost, a block seen lately but not now, stands
at the front of its district.

## Needs you

- The open alerts are listed critical first, numbered as the bell counts them.
- The first is chosen when the city opens. Choose another to draw its way.
- The chosen alert says what its rule means, and links to how to fix it and to the alert itself.

## Simple and Advanced

- **Simple** shows:
  - how many systems are on fire, glowing, and calm;
  - four figures from the Overview;
  - the city, without Veyra's agents, declared blocks, or the streets' rates;
  - Needs you.
- **Advanced** adds:
  - the other four figures;
  - the choice of districts by system, host, or environment, which the dependency map shares;
  - the list of districts with their health;
  - the rates on the busiest streets;
  - the legend;
  - Veyra's agents;
  - blocks seen in the last 7 days but not in the range, drawn as dashed outlines.
