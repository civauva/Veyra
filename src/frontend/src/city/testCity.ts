import type {
  City,
  CityBuilding,
  CityDistrict,
  CityGroup,
  CityPoint,
  CityStreet,
  Topology,
  TopologyNode,
} from "../api/types";
import { shopTopology } from "../topology/testTopology";

/** Plots are three lots wide, two to a row, with streets two tiles wide between them, as the server lays them out. */
const plotWidth = 7;
const street = 2;

/** The district a block stands in under a grouping, as the server decides it (ADR 0052). */
function districtOf(node: TopologyNode, group: CityGroup): string {
  if (node.kind === "external") {
    return "outside";
  }

  if (group === "host") {
    return node.host ? `host:${node.host}` : "none";
  }

  if (group === "environment") {
    return node.environment ? `environment:${node.environment}` : "none";
  }

  return node.system ?? "none";
}

/** A block's floors, from its calls on a log scale, as the server counts them. */
function floorsOf(calls: number | null): number {
  return calls === null ? 2 : Math.min(8, Math.max(2, Math.round(1.4 + Math.log10(calls + 1) * 2.1)));
}

/**
 * A topology laid out as a city, the way the server does it, for tests and the end-to-end mock: districts in the
 * grouping's order two to a row, lots three to a row, the outside beyond the limits, and the calls between districts
 * as streets.
 *
 * @param model - The topology.
 * @param group - The grouping of the districts.
 * @param path - The way of an alert, as node IDs; none by default.
 * @returns The city.
 */
export function cityOf(model: Topology, group: CityGroup = "system", path: string[] | null = null): City {
  const members = new Map<string, TopologyNode[]>();

  for (const node of model.nodes) {
    const id = districtOf(node, group);
    members.set(id, [...(members.get(id) ?? []), node]);
  }

  const order = [
    ...model.groups
      .filter((one) => one.kind === group && members.has(one.id))
      .map((one) => [one.id, one.name, one.kind]),
    ...(members.has("none")
      ? [["none", group === "system" ? "No system" : group === "host" ? "No host" : "No environment", "none"]]
      : []),
  ] as [string, string, CityDistrict["kind"]][];
  const districts: CityDistrict[] = [];
  let y = 0;

  for (let row = 0; row < order.length; row += 2) {
    const pair = order.slice(row, row + 2);
    const depths = pair.map(([id]) => 1 + Math.ceil((members.get(id)?.length ?? 1) / 3) * 2);
    const rowDepth = Math.max(...depths);

    pair.forEach(([id, name, kind], at) => {
      const nodes = members.get(id) ?? [];

      districts.push({
        id,
        kind,
        name,
        x: at * (plotWidth + street),
        y,
        width: plotWidth,
        depth: depths[at] ?? 3,
        street: y + rowDepth + 1,
        criticals: nodes.filter((node) => node.state === "critical").length,
        warnings: nodes.filter((node) => node.state === "warning").length,
        calm: nodes.filter((node) => node.state === "ok").length,
        state: null,
        criticality: null,
      });
    });
    y += rowDepth + street;
  }

  const width = Math.max(plotWidth, ...districts.map((district) => district.x + district.width));
  const limitX = width + 1.5;
  const outside = members.get("outside") ?? [];

  districts.push({
    id: "outside",
    kind: "outside",
    name: "Outside",
    x: limitX + 0.5,
    y: 0,
    width: 3,
    depth: Math.max(3, outside.length * 3),
    street: null,
    criticals: outside.filter((node) => node.state === "critical").length,
    warnings: outside.filter((node) => node.state === "warning").length,
    calm: outside.filter((node) => node.state === "ok").length,
    state: null,
    criticality: null,
  });

  const busiest = Math.max(1, ...model.nodes.map((node) => node.callsPerSecond ?? 0));
  const buildings: CityBuilding[] = districts.flatMap((district) =>
    (members.get(district.id) ?? []).map((node, lot) => ({
      nodeId: node.id,
      name: node.name,
      kind: node.kind,
      district: district.id,
      lot,
      x: district.kind === "outside" ? district.x : district.x + 0.5 + (lot % 3) * 2,
      y: district.kind === "outside" ? 0.5 + lot * 3 : district.y + 0.5 + Math.floor(lot / 3) * 2,
      floors: floorsOf(node.callsPerSecond),
      lit:
        node.callsPerSecond === null
          ? 0.15
          : Math.round((0.15 + (0.75 * Math.log10(node.callsPerSecond + 1)) / Math.log10(busiest + 1)) * 1000) / 1000,
      ghost: false,
      pinned: false,
    })),
  );
  const standing = new Map(buildings.map((building) => [building.nodeId, building]));
  const byId = new Map(districts.map((district) => [district.id, district]));
  const gate = (district: CityDistrict): CityPoint =>
    district.street === null ? { x: limitX, y: 1.5 } : { x: district.x + district.width / 2, y: district.street };
  const pairs = new Map<string, CityStreet>();

  for (const edge of model.edges.filter((one) => one.source !== "agents" && one.kind !== "runs-on")) {
    const from = standing.get(edge.from);
    const to = standing.get(edge.to);

    if (!from || !to || (from.district === to.district && from.district !== "outside")) {
      continue;
    }

    const key = `street:${from.district}->${to.district}`;
    const known = pairs.get(key);
    const calls = (known?.callsPerSecond ?? 0) + (edge.callsPerSecond ?? 0);
    const health = [known?.health ?? "ok", edge.health].includes("failing")
      ? "failing"
      : [known?.health ?? "ok", edge.health].includes("degraded")
        ? "degraded"
        : "ok";
    const a = byId.get(from.district);
    const b = byId.get(to.district);

    if (!a || !b) {
      continue;
    }

    const start = gate(a);
    const end = gate(b);
    const route: CityPoint[] =
      b.street === null
        ? [start, { x: limitX, y: start.y }]
        : start.y === end.y
          ? [start, end]
          : [start, { x: b.x - 1, y: start.y }, { x: b.x - 1, y: end.y }, end];

    pairs.set(key, {
      id: key,
      kind: "street",
      from: from.district,
      to: to.district,
      edges: [...(known?.edges ?? []), edge.id],
      callsPerSecond: calls,
      errorRatio: edge.errorRatio,
      health,
      route,
    });
  }

  const first = buildings.find(
    (building) => model.nodes.find((node) => node.id === building.nodeId)?.column === "entry",
  );
  const users = first ? { x: first.x + 1, y: (byId.get(first.district)?.y ?? 0) - 1.5 } : null;
  const stops = (path ?? []).map((id) => standing.get(id)).filter((one): one is CityBuilding => one !== undefined);
  const counted = districts.reduce(
    (sum, district) => ({
      criticals: sum.criticals + district.criticals,
      warnings: sum.warnings + district.warnings,
      calm: sum.calm + district.calm,
    }),
    { criticals: 0, warnings: 0, calm: 0 },
  );

  return {
    model: path ? { ...model, path } : model,
    group,
    districts,
    buildings,
    streets: [...pairs.values()],
    users,
    limitX,
    width: limitX + 4,
    depth: Math.max(y - street, 3),
    pathRoute:
      stops.length > 0 ? [...(users ? [users] : []), ...stops.map((stop) => ({ x: stop.x + 1, y: stop.y + 1 }))] : null,
    ...counted,
  };
}

/** The shop as a city, by system: Shop and Billing, the hosts and the agent in "No system", Stripe outside. */
export const shopCity: City = cityOf(shopTopology);
