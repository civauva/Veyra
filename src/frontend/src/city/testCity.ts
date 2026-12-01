import type { City, CityBuilding, CityDistrict } from "../api/types";
import { shopTopology } from "../topology/testTopology";

/** The shop's blocks in the "No system" district, and Stripe beyond the city limits. */
const inside = shopTopology.nodes.filter((node) => node.kind !== "external");
const outside = shopTopology.nodes.filter((node) => node.kind === "external");

/** One plot of the city, as the server answers it. */
function district(id: string, kind: CityDistrict["kind"], name: string, rows: number, x = 0): CityDistrict {
  const members = id === "outside" ? outside : inside;

  return {
    id,
    kind,
    name,
    x,
    y: 0,
    width: id === "outside" ? 3 : 7,
    depth: 1 + rows * 2,
    street: id === "outside" ? null : 2 + rows * 2,
    warnings: members.filter((node) => node.state === "warning").length,
    cautions: members.filter((node) => node.state === "caution").length,
    calm: members.filter((node) => node.state === "ok").length,
    state: null,
    criticality: null,
  };
}

const rows = Math.ceil(inside.length / 3);

/** The shop as a city, by system: everyone in "No system", Stripe outside (ADR 0052). */
export const shopCity: City = {
  model: shopTopology,
  group: "system",
  districts: [district("none", "none", "No system", rows), district("outside", "outside", "Outside", 1, 9)],
  buildings: [
    ...inside.map((node, lot): CityBuilding => ({
      nodeId: node.id,
      name: node.name,
      kind: node.kind,
      district: "none",
      lot,
      x: 0.5 + (lot % 3) * 2,
      y: 0.5 + Math.floor(lot / 3) * 2,
      floors: node.callsPerSecond ? Math.min(8, 2 + Math.round(Math.log10(node.callsPerSecond + 1) * 2)) : 2,
      lit: 0.5,
      ghost: false,
      pinned: false,
    })),
    ...outside.map((node, lot): CityBuilding => ({
      nodeId: node.id,
      name: node.name,
      kind: node.kind,
      district: "outside",
      lot,
      x: 9,
      y: 0.5 + lot * 3,
      floors: 3,
      lit: 0.3,
      ghost: false,
      pinned: false,
    })),
  ],
  streets: [],
  users: { x: 1.5, y: -1.5 },
  limitX: 8.5,
  width: 12.5,
  depth: 1 + rows * 2,
  pathRoute: null,
  warnings: shopTopology.nodes.filter((node) => node.state === "warning").length,
  cautions: shopTopology.nodes.filter((node) => node.state === "caution").length,
  calm: shopTopology.nodes.filter((node) => node.state === "ok").length,
};
