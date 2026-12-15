# The City look

City is the third look of Veyra, next to Console and Forecast
([ADR 0053](../adr/0053-city-a-variant-of-console.md)). It draws a topology map as a city: each block a building, each
zone a district, with the calls between them running along the streets. Behind the city are Console's screens.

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

The city draws one of the [topology maps](topology.md#topology-maps) ([ADR 0079](../adr/0079-topology-maps-access-and-city.md)).
**Map** above it chooses which, and the choice is kept in this browser; **Open its page** opens the map. Each zone of
the map is a district and each block a building, standing where the map puts it, so the map's page and the city show
the same drawing.

- A block **linked** to a block Veyra sees stands as tall and as lit as its calls, and burns or glows with its alerts.
- A block only **drawn** on the map, such as a firewall, stands as glass: Veyra does not see it.
- A line of the map between two districts is a street; its lights are the calls seen between the linked blocks.

With no topology map yet, the city says so: people who may edit topology maps are offered the dependency map, to add
blocks to a new map with **+ Add to topology**, and the maps' page; everyone else is asked to ask an Admin.

| What you see | What it means |
| --- | --- |
| A district | One zone of the topology map, such as App tier or DMZ, with a road round it |
| A building's shape | Its kind: a tower for a service, a drum for a database, a low block for a host, a mast for an uptime check, a kiosk for a Veyra agent |
| Outside | Blocks outside the estate, such as a payment provider: beyond the city limits when that district lies past the rest |
| Height | Calls per second |
| Lit windows | How busy it is, against the busiest block |
| Fire | A critical alert is open on it |
| Glow | A warning is open on it |
| Moving lights on a street | Calls between two districts, red where they fail |
| A numbered badge | The alert's number in Needs you |
| The red line | The way of the chosen alert along the map's lines, from the block nothing calls to its cause |

- **The pointer, or the Tab key,** on a building shows its calls, errors, p95, and open alerts.
- **A click, or Enter,** opens its drawer, which shows:
  - what it depends on and what calls it;
  - what would break if it failed;
  - **Watch it**: follow it, add an uptime check, or alert on its logs, as you may
    ([ADR 0068](../adr/0068-where-blocks-run.md));
  - the way to its own screen.

  Escape closes the drawer.
- **A district's name** on the ground, clicked or reached with Tab and Enter, opens the district's drawer: how many
  of its blocks are on fire, glowing, and calm, its blocks (each opens its own drawer), and what breaks if it fails.
- **The city opens fitted to its box.** Zoom with the buttons, Ctrl or ⌘ with the wheel, a pinch, or + and − from
  the keyboard. Drag to move it.
- **On a phone** it opens at full size on the building of the first alert, under Needs you.

## Arranging the city

People whose teams may edit topology maps arrange the city in the Advanced view on a desktop or tablet. It saves the
topology map itself, so the map's page shows the same.

1. Choose **Edit** above the city.
2. Arrange it:
   - **Drag a building** where it belongs, or focus it and press the arrow keys.
   - **Drag a district's name** to move the district with its buildings, or focus the name and press the arrow keys.
   - **Drag the diamond at a district's front corner** to resize it.
3. **Save the map** writes it for everyone. **Cancel** drops every change, and **Undo** and **Redo** step through
   them. If someone saved the map since you began, Save says so: cancel, and move it again.

Everything else about a map, its blocks, lines, zones, names, and links, is edited on the map's own page.

## Needs you

- The open alerts are listed critical first, numbered as the bell counts them.
- The first is chosen when the city opens. Choose another to draw its way.
- The chosen alert says what its rule means, and links to how to fix it and to the alert itself.

## Simple and Advanced

- **Simple** shows:
  - one sentence: how many systems are on fire, glowing, and calm;
  - four figures from the Overview;
  - the city, without the streets' rates;
  - Needs you.
- **Advanced** adds:
  - the other four figures;
  - the list of districts with their health;
  - the rates on the busiest streets;
  - the legend;
  - **Edit**, for people who may edit topology maps.
