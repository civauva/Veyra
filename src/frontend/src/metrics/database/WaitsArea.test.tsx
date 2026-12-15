import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import {
  instrumentsApi,
  type WaitedStatement,
  type WaitedStatements,
  type WaitRow,
  type WaitsByHour,
} from "../../api/client";
import { deadMarks, expectNoDeadMarks } from "../../ui/instruments";
import { WaitsArea } from "./WaitsArea";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, instrumentsApi: { waitsByHour: vi.fn(), waitedStatements: vi.fn() } };
});

// The last 24 hours by the hour, so a pick of them lies in the range "24h".
const thisHour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
const starts = Array.from({ length: 24 }, (_, hour) => new Date(thisHour - (23 - hour) * 3_600_000).toISOString());
const end = new Date(thisHour + 3_600_000).toISOString();

/** A row of the waits read, the same seconds in every step. */
function row(key: string, category: string, perStep: number, types: string[] = [key]): WaitRow {
  return {
    key,
    category,
    simple: category === "Lock" ? "waits for a lock" : "waits for the disk",
    types,
    seconds: perStep * starts.length,
    averageSeconds: perStep,
    cells: starts.map(() => perStep),
    system: false,
  };
}

/** The waits read with these rows. */
function waits(rows: WaitRow[], group: string): WaitsByHour {
  return {
    range: "24h",
    bucketSeconds: 3_600,
    group,
    starts,
    rows,
    total: rows.length,
    maxSeconds: Math.max(...rows.flatMap((one) => one.cells.map((cell) => cell ?? 0))),
    from: starts[0] ?? "",
    to: end,
  };
}

const statements: WaitedStatements = {
  from: starts[0] ?? "",
  to: end,
  types: [],
  read: 2_880,
  maxRead: 100_000,
  sort: "-waited",
  statements: [
    {
      queryHash: "0xA1",
      database: "Shop",
      name: "Select of Invoices by CustomerId",
      text: "SELECT … FROM dbo.Invoices WHERE CustomerId = @c",
      waitedSeconds: 6_840,
      samples: 228,
      sessions: 12,
      runs: 41_280,
      averageWaitMs: 166,
      longestWaitMs: 480_000,
      waitTypes: ["LCK_M_S"],
      plans: ["0xP1", "0xP2"],
      blockedBy: {
        sessionId: 87,
        program: "billing-job",
        host: "app-01",
        queryHash: "0xB7",
        name: "Update of Invoices",
        text: "UPDATE dbo.Invoices SET …",
        samples: 200,
      },
      findings: [],
      advice: [
        {
          kind: "index",
          severity: "warning",
          title: "Index would help",
          why: "",
          fix: "",
          script: null,
          share: 0.2,
          index: null,
        },
      ],
      command: "",
      program: "",
    },
  ],
};

/** Work SQL Server gives no query hash (VEY-244): a nightly backup, and a consistency check run by hand. */
const commands: WaitedStatement[] = [
  {
    queryHash: "",
    database: "Shop",
    name: "BACKUP DATABASE",
    text: "BACKUP DATABASE [Shop] TO DISK = N'D:\\backup\\shop.bak'",
    waitedSeconds: 1_980,
    samples: 66,
    sessions: 1,
    runs: null,
    averageWaitMs: null,
    longestWaitMs: 30_000,
    waitTypes: ["ASYNC_IO_COMPLETION"],
    plans: [],
    blockedBy: null,
    findings: [],
    advice: [],
    command: "BACKUP DATABASE",
    program: "SQLAgent - TSQL JobStep (Job 0x1F)",
  },
  {
    queryHash: "",
    database: "Shop",
    name: "DBCC",
    text: "DBCC CHECKDB (Shop)",
    waitedSeconds: 30,
    samples: 1,
    sessions: 1,
    runs: null,
    averageWaitMs: null,
    longestWaitMs: 4_000,
    waitTypes: ["ASYNC_IO_COMPLETION"],
    plans: [],
    blockedBy: null,
    findings: [],
    advice: [],
    command: "DBCC",
    program: "Microsoft SQL Server Management Studio - Query",
  },
];

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{decodeURIComponent(`${location.pathname}${location.search}`)}</p>;
}

/** Renders the Waits area of sql-01 over the last 24 hours, in the look whose backups are in the given area. */
function renderArea(advanced: boolean, search = "range=24h", backupsArea?: string) {
  return render(
    <MemoryRouter initialEntries={[`/databases/microsoft.sql_server/sql-01/waits?${search}`]}>
      <div data-view={advanced ? "advanced" : "simple"}>
        <WaitsArea
          engine="microsoft.sql_server"
          server="sql-01"
          range="24h"
          advanced={advanced}
          backupsArea={backupsArea}
        />
      </div>
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(instrumentsApi.waitsByHour).mockImplementation((_engine, _server, range, options) => {
    const before = typeof range === "string" && range.includes("~");

    if (options?.group === "category") {
      return Promise.resolve(
        waits(
          before
            ? [row("Disk I/O", "Disk I/O", 30), row("Lock", "Lock", 5)]
            : [row("Lock", "Lock", 40), row("Disk I/O", "Disk I/O", 20)],
          "category",
        ),
      );
    }

    return Promise.resolve(waits([row("LCK_M_S", "Lock", 40), row("PAGEIOLATCH_SH", "Disk I/O", 20)], "type"));
  });
  vi.mocked(instrumentsApi.waitedStatements).mockResolvedValue(statements);
});

describe("WaitsArea", () => {
  it("WaitsArea_Simple_SaysWhatItWaitedForAgainstItsUsual_WithoutTheHeatMap", async () => {
    renderArea(false);

    expect(
      await screen.findByText(
        "Over the last 24 hours, sql-01 waited mostly for locks: 67% of all waiting, 5 times its usual 14%. " +
          "Find the session that holds the locks on Blocking, and keep its transactions short.",
      ),
    ).toBeVisible();

    const figures = screen.getByRole("list", { name: "Figures" });
    expect(within(figures).getAllByRole("listitem")).toHaveLength(3);
    expect(figures).toHaveTextContent(/Waiting for locks.*67%of all waiting · usual 14%/);
    expect(screen.getByRole("list", { name: "What it waited for" })).toHaveTextContent(
      /Sessions wait for a lock another session holds.*16 minusual 2 min/,
    );
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(instrumentsApi.waitedStatements).not.toHaveBeenCalled();
  });

  it("WaitsArea_Advanced_DrawsTheWaitsBySqlServersOwnNames_AndNoDeadMarks", async () => {
    const { container } = renderArea(true);

    const map = await screen.findByRole("application", { name: /^Waits by hour/ });
    await screen.findByRole("table", { name: "Statements that waited" });

    expect(map).toBeVisible();
    expect(screen.getByText("LCK_M_S")).toBeInTheDocument();
    expect(instrumentsApi.waitsByHour).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-01",
      "24h",
      expect.objectContaining({ group: "type", steps: expect.any(Number) }),
      expect.anything(),
    );
    expectNoDeadMarks(container);
  });

  it("WaitsArea_Advanced_ReadsTheMapOnceOnOpen_AtTheWidthMeasured", async () => {
    // The box measures 120 pixels after the first paint, room for 20 steps rather than the fallback's 24.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly report: ResizeObserverCallback) {}

        observe() {
          setTimeout(() =>
            this.report([{ contentRect: { width: 120, height: 200 } } as ResizeObserverEntry], {} as ResizeObserver),
          );
        }

        disconnect() {}
      },
    );

    try {
      renderArea(true);
      await screen.findByRole("application", { name: /^Waits by hour/ });

      const byType = () =>
        vi.mocked(instrumentsApi.waitsByHour).mock.calls.filter(([, , , options]) => options?.group === "type");
      await waitFor(() => expect(byType().at(-1)?.[3]).toEqual(expect.objectContaining({ steps: 20 })));
      expect(byType()).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("WaitsArea_CellClicked_PicksItInTheAddress_AndAsksForItsStatementsByType", async () => {
    renderArea(true);

    const map = await screen.findByRole("application", { name: /^Waits by hour/ });
    fireEvent.focus(map);
    fireEvent.keyDown(map, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent("Click to list the statements that waited");
    fireEvent.keyDown(map, { key: "Enter" });

    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent(`cells=${starts[0]}`));
    expect(screen.getByTestId("address")).toHaveTextContent("range=24h");
    await waitFor(() =>
      expect(instrumentsApi.waitedStatements).toHaveBeenLastCalledWith(
        "microsoft.sql_server",
        "sql-01",
        expect.objectContaining({ from: starts[0], to: starts[1], types: ["LCK_M_S"] }),
        expect.anything(),
      ),
    );
    expect(screen.getByRole("button", { name: /^Clear the pick/ })).toBeVisible();
    expect(screen.getByRole("region", { name: "Statements that waited in the pick" })).toBeVisible();
  });

  it("WaitsArea_HeadingSorted_AsksTheServerInItsOwnNames", async () => {
    renderArea(true, "range=24h&waitsSort=runs.asc");

    const table = await screen.findByRole("table", { name: "Statements that waited" });
    expect(instrumentsApi.waitedStatements).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-01",
      expect.objectContaining({ sort: "runs" }),
      expect.anything(),
    );

    fireEvent.click(within(table).getByRole("link", { name: /^Waited/ }));

    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent("waitsSort=waited.desc"));
    await waitFor(() =>
      expect(instrumentsApi.waitedStatements).toHaveBeenLastCalledWith(
        "microsoft.sql_server",
        "sql-01",
        expect.objectContaining({ sort: "-waited" }),
        expect.anything(),
      ),
    );
  });

  it("WaitsArea_StatementRow_LeadsToItsPage_ItsBlockerAndPlansToTheirs", async () => {
    renderArea(true);

    const table = await screen.findByRole("table", { name: "Statements that waited" });

    expect(within(table).getByRole("link", { name: /^Select of Invoices by CustomerId/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries/0xA1?range=24h",
    );
    expect(within(table).getByRole("link", { name: /^Blocked by billing-job · session 87/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries/0xB7?range=24h",
    );
    expect(within(table).getByRole("link", { name: /^Plan 2 of/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries/0xA1?plan=0xP2&range=24h",
    );
    expect(within(table).getByText("Index would help")).toBeVisible();
  });

  it("WaitsArea_CommandWithoutAQueryHash_IsListedByItsCommand_ABackupLeadingToTheBackups", async () => {
    vi.mocked(instrumentsApi.waitedStatements).mockResolvedValue({ ...statements, statements: commands });
    renderArea(true, "range=24h", "backups");

    const table = await screen.findByRole("table", { name: "Statements that waited" });

    // A backup opens the server's backups, in the area the look keeps them in.
    expect(within(table).getByRole("link", { name: /^BACKUP DATABASE/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/backups?range=24h",
    );
    expect(within(table).getByText(/SQLAgent - TSQL JobStep/)).toBeVisible();
    // A consistency check has no page of its own: its row says what ran it and leads nowhere.
    const dbcc = within(table).getByText("DBCC").closest("tr");
    expect(dbcc).not.toBeNull();
    expect(within(dbcc as HTMLElement).queryByRole("link")).toBeNull();
    expect(within(dbcc as HTMLElement).getByText(/Management Studio/)).toBeVisible();
  });

  it("WaitsArea_BackupInTheForecastLook_LeadsToItsDatabasesArea", async () => {
    vi.mocked(instrumentsApi.waitedStatements).mockResolvedValue({ ...statements, statements: commands });
    renderArea(true);

    const table = await screen.findByRole("table", { name: "Statements that waited" });

    expect(within(table).getByRole("link", { name: /^BACKUP DATABASE/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/storage?range=24h",
    );
  });

  it("WaitsArea_NothingSeenWaiting_SaysWhyTheMapCanStillShowWaits", async () => {
    vi.mocked(instrumentsApi.waitedStatements).mockResolvedValue({ ...statements, statements: [] });
    renderArea(true);

    expect(await screen.findByText(/The live view saw no statement waiting/)).toHaveTextContent(
      /SQL Server's own work.*shorter than one read/,
    );
  });

  it("WaitsArea_Categories_AskForCategoryRows_AndDropThePick", async () => {
    renderArea(true, `range=24h&cells=${starts[0]}~${starts[1]}~LCK_M_S`);

    await screen.findByRole("application", { name: /^Waits by hour/ });
    fireEvent.click(screen.getByRole("button", { name: "Categories" }));

    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent("waitsBy=category"));
    expect(screen.getByTestId("address")).not.toHaveTextContent("cells=");
  });

  it("WaitsArea_QueriesSortInTheAddress_AsksForTheMostWaited", async () => {
    // A change of area keeps Queries' order; the waits read would refuse it, so Waits keeps an order of its own.
    renderArea(true, "range=24h&sort=reads.desc");

    await screen.findByRole("table", { name: "Statements that waited" });
    expect(instrumentsApi.waitedStatements).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-01",
      expect.objectContaining({ sort: "-waited" }),
      expect.anything(),
    );
  });

  it("WaitsArea_EditedSortOfAColumnTheServerCannotSort_AsksForTheMostWaited", async () => {
    renderArea(true, "range=24h&waitsSort=statement.desc");

    await screen.findByRole("table", { name: "Statements that waited" });
    expect(instrumentsApi.waitedStatements).toHaveBeenCalledTimes(1);
    expect(instrumentsApi.waitedStatements).toHaveBeenLastCalledWith(
      "microsoft.sql_server",
      "sql-01",
      expect.objectContaining({ sort: "-waited" }),
      expect.anything(),
    );
  });

  it("WaitsArea_CategoryPicked_ReadsItsTypesOnce_AfterTheMapAnswers", async () => {
    let answer: (value: WaitsByHour) => void = () => undefined;
    vi.mocked(instrumentsApi.waitsByHour).mockImplementation((_engine, _server, _range, options) =>
      options?.steps === undefined
        ? Promise.resolve(waits([row("Lock", "Lock", 40)], "category"))
        : new Promise((resolve) => {
            answer = resolve;
          }),
    );
    renderArea(true, `range=24h&waitsBy=category&cells=${starts[0]}~${starts[1]}~Lock`);

    await screen.findByText(/waited mostly for locks/);
    expect(instrumentsApi.waitedStatements).not.toHaveBeenCalled();

    answer(waits([row("Lock", "Lock", 40, ["LCK_M_S", "LCK_M_X"])], "category"));

    await waitFor(() => expect(instrumentsApi.waitedStatements).toHaveBeenCalledTimes(1));
    expect(instrumentsApi.waitedStatements).toHaveBeenCalledWith(
      "microsoft.sql_server",
      "sql-01",
      expect.objectContaining({ types: ["LCK_M_S", "LCK_M_X"] }),
      expect.anything(),
    );
  });

  it("WaitsArea_CategoryPicked_MapFails_SaysSo_AndReadsNothing", async () => {
    vi.mocked(instrumentsApi.waitsByHour).mockImplementation((_engine, _server, _range, options) =>
      options?.steps === undefined
        ? Promise.resolve(waits([row("Lock", "Lock", 40)], "category"))
        : Promise.reject(new Error("down")),
    );
    renderArea(true, `range=24h&waitsBy=category&cells=${starts[0]}~${starts[1]}~Lock`);

    expect(await screen.findByText(/The pick names no wait type the heat map shows/)).toBeVisible();
    expect(instrumentsApi.waitedStatements).not.toHaveBeenCalled();
  });

  it("WaitsArea_PickOutsideTheRange_IsDropped", async () => {
    // A pick of a week ago, kept from a wider range, no longer lies in the last 24 hours.
    const weekAgo = new Date(thisHour - 7 * 86_400_000).toISOString();
    const hourLater = new Date(thisHour - 7 * 86_400_000 + 3_600_000).toISOString();
    renderArea(true, `range=24h&cells=${weekAgo}~${hourLater}~LCK_M_S`);

    await waitFor(() => expect(screen.getByTestId("address")).not.toHaveTextContent("cells="));
    await screen.findByRole("table", { name: "Statements that waited" });
    expect(screen.queryByRole("button", { name: /^Clear the pick/ })).not.toBeInTheDocument();
    expect(instrumentsApi.waitedStatements).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ from: weekAgo }),
      expect.anything(),
    );
  });

  it("WaitsArea_SimpleFiguresAndList_LeadWhereTheCauseIs_EachExplained", async () => {
    const { container } = renderArea(false);

    const figures = await screen.findByRole("list", { name: "Figures" });
    expect(within(figures).getByRole("link", { name: /^Waiting for locks: 67%/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/blocking?range=24h",
    );
    expect(within(figures).getByRole("link", { name: /^Waiting for the disk: 33%/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries?sort=reads.desc&range=24h",
    );
    expect(within(figures).getByRole("link", { name: /^Waited in all/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/queries?range=24h",
    );
    expect(within(figures).getAllByRole("button", { name: /^What .* means$/ })).toHaveLength(3);

    const list = screen.getByRole("list", { name: "What it waited for" });
    expect(within(list).getByRole("link", { name: /^Sessions wait for a lock/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01/blocking?range=24h",
    );
    // Simple draws no instrument; its marks still lead somewhere.
    expect(deadMarks(container)).toEqual([]);
  });
});
