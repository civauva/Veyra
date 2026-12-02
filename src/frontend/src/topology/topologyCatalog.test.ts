import { describe, expect, it } from "vitest";

import {
  applyCatalog,
  emptyCatalog,
  groupInto,
  parseNodeId,
  putEdge,
  removeEdge,
  removeSystem,
  sameAsChoices,
  setNode,
} from "./topologyCatalog";
import { layoutMap } from "./topologyLayout";
import { orderEventsId, shopCatalog, shopNodes, shopSeen, shopTopology } from "./testTopology";

describe("topologyCatalog", () => {
  it("parseNodeId_NameWithColons_KeepsTheName", () => {
    expect(parseNodeId("external::localhost:4317")).toEqual({
      kind: "external",
      environment: null,
      name: "localhost:4317",
    });
    expect(parseNodeId("service:production:orders-api")).toEqual({
      kind: "service",
      environment: "production",
      name: "orders-api",
    });
    expect(parseNodeId("queue::orders").kind).toBe("external");
  });

  it("setNode_NothingLeftSet_DropsTheBlock", () => {
    const pinned = setNode(emptyCatalog, "service:p:a", { pinned: { x: 1, y: 2 } });

    expect(pinned.nodes).toEqual([
      { id: "service:p:a", system: null, criticality: null, pinned: { x: 1, y: 2 }, hidden: false },
    ]);
    expect(setNode(pinned, "service:p:a", { pinned: null }).nodes).toEqual([]);
  });

  it("setNode_OnlyPinnedToItsLotOrTheSameAsAnother_KeepsTheBlock", () => {
    const lot = setNode(emptyCatalog, "service:p:a", { cityPinned: true });
    const joined = setNode(emptyCatalog, "database:p:postgresql 127.0.0.1", { sameAs: "database:p:postgresql pg-01" });

    expect(lot.nodes).toHaveLength(1);
    expect(joined.nodes[0]?.sameAs).toBe("database:p:postgresql pg-01");
    expect(setNode(joined, "database:p:postgresql 127.0.0.1", { sameAs: null }).nodes).toEqual([]);
  });

  it("applyCatalog_BlockSameAsAnother_DrawsItsLinesToTheOtherAndItNoMore", () => {
    const { catalogDb, ordersDb, catalog } = shopNodes;
    const joined = applyCatalog(shopSeen, setNode(emptyCatalog, catalogDb.id, { sameAs: ordersDb.id }));

    // ADR 0055: catalog-db is drawn as orders-db, with its line, until the join is undone.
    expect(joined.nodes.some((node) => node.id === catalogDb.id)).toBe(false);
    expect(joined.edges.some((edge) => edge.from === catalog.id && edge.to === ordersDb.id)).toBe(true);
    expect(joined.edges.some((edge) => edge.to === catalogDb.id)).toBe(false);
  });

  it("sameAsChoices_ByKind_OffersOnlyBlocksItCanBe", () => {
    const { catalogDb, ordersDb, stripe, payments, orders, agent } = shopNodes;

    expect(sameAsChoices(shopSeen, catalogDb.id).map((node) => node.id)).toEqual([ordersDb.id]);
    expect(sameAsChoices(shopSeen, stripe.id).map((node) => node.kind)).not.toContain("database");
    expect(sameAsChoices(shopSeen, stripe.id).map((node) => node.id)).toContain(payments.id);
    expect(sameAsChoices(shopSeen, orders.id).every((node) => node.kind === "service" && node.id !== orders.id)).toBe(
      true,
    );
    expect(sameAsChoices(shopSeen, agent.id)).toEqual([]);
  });

  it("groupInto_ExistingName_AddsToItAndANewNameMakesASystem", () => {
    const joined = groupInto(shopCatalog, "billing", null, [shopNodes.app01.id]);

    expect(joined.system).toBe("sys-2");
    expect(joined.catalog.systems).toHaveLength(2);

    const made = groupInto(shopCatalog, " Infrastructure ", "low", [shopNodes.app01.id]);

    expect(made.system).toMatch(/^sys-[0-9a-f]{12}$/);
    expect(made.system).not.toBe("sys-3");
    expect(made.catalog.systems.at(-1)).toEqual({ id: made.system, name: "Infrastructure", criticality: "low" });
  });

  it("removeSystem_Members_StayInNoSystem", () => {
    const removed = removeSystem(shopCatalog, "sys-2");

    expect(removed.systems.map((one) => one.id)).toEqual(["sys-1"]);
    expect(removed.nodes.find((one) => one.id === shopNodes.payments.id)).toMatchObject({
      system: null,
      criticality: "critical",
    });
    // Nothing else was set on api.stripe.com, so it leaves the catalog.
    expect(removed.nodes.some((one) => one.id === shopNodes.stripe.id)).toBe(false);
  });

  it("putEdgeAndRemoveEdge_ByFromToAndKind", () => {
    const edge = {
      from: shopNodes.payments.id,
      to: "external::adyen.com",
      kind: "calls" as const,
      criticality: null,
      note: null,
    };
    const added = putEdge(shopCatalog, edge);
    const edited = putEdge(added, { ...edge, note: "Fallback" }, edge);

    expect(edited.edges).toHaveLength(2);
    expect(edited.edges[1]?.note).toBe("Fallback");
    expect(removeEdge(edited, edge).edges).toEqual(shopCatalog.edges);
  });

  it("applyCatalog_Catalog_DrawsWhatWasSetByHand", () => {
    const map = applyCatalog(shopSeen, setNode(shopCatalog, shopNodes.sql01.id, { hidden: true }));

    expect(map.nodes.find((node) => node.id === orderEventsId)).toMatchObject({
      declared: true,
      label: "Declared",
      kind: "external",
      system: "sys-2",
    });
    expect(map.edges.find((edge) => edge.to === orderEventsId)).toMatchObject({ source: "declared", kind: "writes" });
    expect(map.nodes.some((node) => node.id === shopNodes.sql01.id)).toBe(false);
    expect(map.edges.some((edge) => edge.to === shopNodes.sql01.id)).toBe(false);
    expect(map.hidden).toEqual([{ id: shopNodes.sql01.id, name: "sql-01", label: "Host" }]);
    expect(map.groups.filter((group) => group.kind === "system").map((group) => group.nodeIds.length)).toEqual([7, 4]);
  });

  it("applyCatalog_ShownAgain_ComesBackFromTheTray", () => {
    const hidden = applyCatalog(shopSeen, setNode(shopCatalog, shopNodes.catalog.id, { hidden: true }));
    const shown = applyCatalog(hidden, shopCatalog);

    expect(shown.hidden).toEqual([]);
    expect(shown.nodes.find((node) => node.id === shopNodes.catalog.id)).toMatchObject({
      name: "catalog-api",
      system: "sys-1",
    });
  });

  it("layoutMap_BySystem_BandsWithAFrameAcrossTheMap", () => {
    const layout = layoutMap(shopTopology, "system");
    const shop = layout.frames.find((frame) => frame.systemId === "sys-1");
    const billing = layout.frames.find((frame) => frame.systemId === "sys-2");
    const top = (id: string) => layout.nodes.find((placed) => placed.node.id === id)?.y ?? 0;

    expect(shop).toMatchObject({ label: "Shop", sub: "7 blocks", criticality: "critical" });
    expect(billing).toMatchObject({ label: "Billing", sub: "4 blocks", criticality: "normal" });
    expect(shop?.width).toBe(billing?.width);
    expect(top(shopNodes.payments.id)).toBeGreaterThan((shop?.y ?? 0) + (shop?.height ?? 0));
    // Blocks in no system are left loose, under the systems.
    expect(top(shopNodes.agent.id)).toBeGreaterThan((billing?.y ?? 0) + (billing?.height ?? 0));
    expect(layout.edges.some((placed) => placed.edge.kind === "runs-on")).toBe(false);
  });

  it("layoutMap_Pinned_GoesWhereItWasPinnedInsideItsFrame", () => {
    const map = applyCatalog(shopSeen, setNode(shopCatalog, shopNodes.stripe.id, { pinned: { x: 1200, y: 640 } }));
    const layout = layoutMap(map, "system");
    const stripe = layout.nodes.find((placed) => placed.node.id === shopNodes.stripe.id);
    const billing = layout.frames.find((frame) => frame.systemId === "sys-2");

    expect(stripe).toMatchObject({ x: 1200, y: 640 });
    expect((billing?.x ?? 0) + (billing?.width ?? 0)).toBeGreaterThanOrEqual(1200 + (stripe?.width ?? 0));
    expect(layout.width).toBeGreaterThan(1200 + (stripe?.width ?? 0));
  });
});
