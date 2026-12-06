import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import type { ChartLine, HostProgram, HostPrograms } from "../api/types";
import { expectNoDeadMarks } from "../ui/instruments";
import { ProgramsPanel } from "./ProgramsPanel";

const line = (label: string, value: number): ChartLine => ({
  label,
  points: [{ at: "2026-11-30T05:00:00.000Z", value }],
  latest: value,
});

const program = (name: string, gigabytes: number, extra: Partial<HostProgram> = {}): HostProgram => ({
  name,
  memoryBytes: gigabytes * 1024 ** 3,
  peakMemoryBytes: gigabytes * 1024 ** 3,
  memoryChangeBytes: 0.1 * 1024 ** 3,
  cpuRatio: 0.05,
  processes: 1,
  memory: line("memory", gigabytes * 1024 ** 3),
  cpu: line("cpu", 0.05),
  ...extra,
});

const programs: HostPrograms = {
  programs: [
    program("sqlservr.exe", 14),
    program("chrome.exe", 6, { processes: 31, memoryChangeBytes: 3.8 * 1024 ** 3, cpuRatio: 0.09 }),
    program("devenv.exe", 3),
    program("dotnet.exe", 1.8, { processes: 4 }),
    program("MsMpEng.exe", 0.6),
    program("Teams.exe", 0.5),
  ],
  othersCount: 118,
  othersMemoryBytes: 2.9 * 1024 ** 3,
};

describe("ProgramsPanel", () => {
  it("ProgramsPanel_Simple_ListsWhatTheServerSentAsBarsWithTheirProcessesCpuAndGrowth", () => {
    // The server sends the Simple view the five biggest and counts the rest with the others (ADR 0058).
    const simple = { ...programs, programs: programs.programs.slice(0, 5), othersCount: 119 };
    const { container } = render(
      <MemoryRouter>
        <ProgramsPanel programs={simple} advanced={false} />
      </MemoryRouter>,
    );

    const bars = screen.getAllByRole("link", { name: /Click to see its memory and CPU/ });
    expect(bars).toHaveLength(5);
    expect(bars[1]).toHaveAccessibleName(/^chrome\.exe \(31\): 6 GB/);
    expect(container).toHaveTextContent("CPU 9% · +3.8 GB in the range");
    expect(screen.getByText("the 5 biggest of 124")).toBeInTheDocument();
    expect(screen.queryByText(/Everything else/)).not.toBeInTheDocument();
    expect(screen.getByText(/The Advanced view lists up to twenty programs/)).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("ProgramsPanel_OpenedProgram_ShowsItsLinesAndItsBarCloses", () => {
    render(
      <MemoryRouter initialEntries={["/hosts/dev-1/programs?program=chrome.exe"]}>
        <ProgramsPanel programs={programs} advanced />
      </MemoryRouter>,
    );

    expect(screen.getByText("Everything else (118 programs): 2.9 GB")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^chrome\.exe: memory/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^chrome\.exe: CPU/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^chrome\.exe \(31\).*Click to close its lines$/ })).toHaveAttribute(
      "href",
      "/hosts/dev-1/programs",
    );
  });
  it("ProgramsPanel_PickedProgramNotInTheAnswer_SaysSoAndClearsThePick", () => {
    // A link kept from another range, or from the Advanced view, can name a program this answer does not hold.
    const { container } = render(
      <MemoryRouter initialEntries={["/hosts/dev-1/programs?range=6h&program=backup.exe"]}>
        <ProgramsPanel programs={programs} advanced={false} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/backup\.exe is not among the programs read over this range/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Clear the pick" })).toHaveAttribute(
      "href",
      "/hosts/dev-1/programs?range=6h",
    );
    expect(screen.queryByRole("img", { name: /^backup\.exe/ })).not.toBeInTheDocument();
    expectNoDeadMarks(container);
  });
});
