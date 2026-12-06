import { useRef } from "react";
import { Link, useLocation } from "react-router";

import type { HostProgram, HostPrograms } from "../api/types";
import { RankedBars, TimeChart, type Lead } from "../ui/instruments";
import { useHashPulse } from "../ui/useHashPulse";
import { seriesOf } from "./hostLinks";
import { formatAmount, formatShare } from "./metricFormat";
import { PanelName } from "./TileName";

/** The colours of the programs in the memory chart, biggest first. */
const colors = ["var(--accent)", "var(--error-fg)", "var(--info-fg)", "var(--ok-fg)", "var(--warning-fg)"];

/** How much a program's memory grows in the range before it is marked as growing. */
const growing = 256 * 1024 * 1024;

/** The address parameter that names the program whose own lines are open. */
const programParam = "program";

/** Props for {@link ProgramsPanel}. */
export interface ProgramsPanelProps {
  /** The host's programs, as the server answered them: the five biggest for the Simple view, twenty otherwise. */
  programs: HostPrograms;
  /** Whether the Advanced view shows them: the rest, the chart of the biggest five, and a program's CPU. */
  advanced: boolean;
}

/**
 * The programs on a host by memory (VEY-107, ADR 0040), as ranked bars: each program's processes added up, with its
 * memory now, its share of the CPUs, how many processes run, and how much its memory grew in the range. The server
 * sends the five biggest for the Simple view and twenty for the Advanced one, so the panel never hides a program.
 *
 * A program's bar opens its own lines under the bars, its name in the address as `program=`: its memory over the
 * range, and in the Advanced view its CPU. The Advanced view also charts the biggest five, whose legend entries open
 * the same. When the address names a program this answer does not hold, as a link kept from another range, the panel
 * says so and offers to clear the pick. A link to `#host-programs`, as from a low-memory alert, scrolls here.
 *
 * @param props - The programs and the view.
 * @returns The panel.
 */
export function ProgramsPanel({ programs, advanced }: ProgramsPanelProps) {
  const section = useRef<HTMLElement>(null);
  const location = useLocation();
  const opened = new URLSearchParams(location.search).get(programParam);
  const shown = programs.programs;
  const chosen = shown.find((program) => program.name === opened) ?? null;
  const biggest = shown.slice(0, colors.length);

  useHashPulse("host-programs", section, true);

  /** This address with a program's lines open, or with none when the name is null. */
  function addressWith(name: string | null): string {
    const next = new URLSearchParams(location.search);

    if (name === null) {
      next.delete(programParam);
    } else {
      next.set(programParam, name);
    }

    const search = next.toString();

    return `${location.pathname}${search ? `?${search}` : ""}`;
  }

  /** Where a program leads: its own lines, or, when they are open, back to the bars alone. */
  function leadOf(name: string): Lead {
    return {
      href: addressWith(opened === name ? null : name),
      says: opened === name ? "Click to close its lines" : "Click to see its memory and CPU",
    };
  }

  return (
    <section
      data-panel
      className="metric-panel wide"
      id="host-programs"
      ref={section}
      aria-labelledby="host-programs-name"
    >
      <div className="metric-panel-head">
        <PanelName id="host-programs-name" name="Programs by memory">
          Each program&apos;s processes added up under its name: the memory it uses now, its share of all CPUs over the
          last five minutes, and how much its memory grew in the range. Programs under 30 MiB are not read. A program
          whose memory keeps growing is the one to look at when the host runs short of memory. A program opens its own
          memory and CPU over the range.
        </PanelName>
        <span>
          {advanced || programs.othersCount === 0
            ? `the ${shown.length} biggest`
            : `the ${shown.length} biggest of ${shown.length + programs.othersCount}`}
        </span>
      </div>
      <RankedBars
        title="Programs by memory"
        format={(value) => formatAmount(value)}
        items={shown.map((program) => ({
          key: program.name,
          label:
            program.processes !== null && program.processes > 1
              ? `${program.name} (${program.processes})`
              : program.name,
          detail: detailOf(program),
          badge: (program.memoryChangeBytes ?? 0) > growing ? "growing" : undefined,
          value: program.memoryBytes ?? 0,
          tone: (program.memoryChangeBytes ?? 0) > growing ? "warning" : "accent",
        }))}
        bar={(item) => leadOf(item.key)}
      />
      {advanced && programs.othersCount > 0 && (
        <p className="metric-note">
          Everything else ({programs.othersCount} {programs.othersCount === 1 ? "program" : "programs"}):{" "}
          {formatAmount(programs.othersMemoryBytes)}
        </p>
      )}
      {chosen && <ProgramLines program={chosen} advanced={advanced} />}
      {opened !== null && chosen === null && (
        <p className="metric-note">
          {opened} is not among the programs read over this range. <Link to={addressWith(null)}>Clear the pick</Link>
        </p>
      )}
      {advanced && biggest.length > 0 && (
        <TimeChart
          title="Memory per program"
          format={(value) => formatAmount(value)}
          tallest={320}
          series={biggest.map((program, at) => ({
            ...seriesOf(program.memory, { color: colors[at] ?? "var(--muted)", name: program.name }),
            lead: leadOf(program.name),
          }))}
        />
      )}
      {!advanced && programs.othersCount > 0 && (
        <p className="metric-more">The Advanced view lists up to twenty programs and charts their memory.</p>
      )}
    </section>
  );
}

/** A program's figures beside its bar: its CPU and how much its memory grew in the range. */
function detailOf(program: HostProgram): string {
  const cpu = program.cpuRatio === null ? "CPU —" : `CPU ${formatShare(program.cpuRatio)}`;
  const growth = program.memoryChangeBytes;
  const change = growth === null ? "no change known" : `${growth >= 0 ? "+" : ""}${formatAmount(growth)} in the range`;

  return `${cpu} · ${change}`;
}

/** A program's own lines: its memory over the range, and in the Advanced view its CPU. */
function ProgramLines({ program, advanced }: { program: HostProgram; advanced: boolean }) {
  return (
    <div className="programs-lines" aria-label={`${program.name} over the range`} role="group">
      <TimeChart
        title={`${program.name}: memory`}
        format={(value) => formatAmount(value)}
        series={[seriesOf(program.memory, { color: "var(--accent)", name: "Memory", filled: true })]}
      />
      {advanced && (
        <TimeChart
          title={`${program.name}: CPU`}
          max={1}
          format={formatShare}
          series={[seriesOf(program.cpu, { color: "var(--info-fg)", name: "CPU" })]}
        />
      )}
    </div>
  );
}
