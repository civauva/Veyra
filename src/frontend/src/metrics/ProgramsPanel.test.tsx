import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import type { ChartLine, HostProgram, HostPrograms } from "../api/types";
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
  it("lists the five biggest in the Simple view, with their processes, CPU, and growth", () => {
    render(
      <MemoryRouter>
        <ProgramsPanel programs={programs} advanced={false} />
      </MemoryRouter>,
    );

    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[1]).toHaveTextContent("chrome.exe (31)");
    expect(rows[1]).toHaveTextContent("6 GB");
    expect(rows[1]).toHaveTextContent("9%");
    expect(rows[1]).toHaveTextContent("+3.8 GB");
    expect(screen.queryByText(/Everything else/)).not.toBeInTheDocument();
    expect(screen.getByText(/The Advanced view lists every program/)).toBeInTheDocument();
  });

  it("lists every program and the rest in the Advanced view, and opens a program's own lines", () => {
    render(
      <MemoryRouter>
        <ProgramsPanel programs={programs} advanced />
      </MemoryRouter>,
    );

    expect(screen.getByText("Everything else (118 programs)")).toBeInTheDocument();
    const chrome = screen.getByRole("button", { name: "chrome.exe" });
    fireEvent.click(chrome);

    expect(chrome).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("img", { name: /chrome\.exe: memory/ })).toBeInTheDocument();
  });
});
