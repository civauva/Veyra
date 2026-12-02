import { useRef, useState } from "react";

import type { HostProgram, HostPrograms } from "../api/types";
import { useHashPulse } from "../ui/useHashPulse";
import { LineChart } from "./LineChart";
import { formatAmount, formatShare } from "./metricFormat";
import { PanelName } from "./TileName";

/** The programs the Simple view lists. */
const simpleCount = 5;

/** The colours of the programs in the memory chart, biggest first. */
const colors = ["var(--accent)", "var(--error-fg)", "var(--info-fg)", "var(--ok-fg)", "var(--warning-fg)"];

/** Props for {@link ProgramsPanel}. */
export interface ProgramsPanelProps {
  /** The host's programs, as the server answered them. */
  programs: HostPrograms;
  /** Whether the Advanced view shows them: every program, the chart, and each program's own lines. */
  advanced: boolean;
}

/**
 * The programs on a host by memory (VEY-107, ADR 0040): each program's processes added up, with its memory now, its
 * share of the CPUs, how many processes run, and how much its memory grew in the range. The Simple view lists the five
 * biggest; the Advanced view lists every program shown, charts the biggest five, and opens a program's own memory and
 * CPU over the range. A link to `#host-programs`, as from a low-memory alert, scrolls here.
 *
 * @param props - The programs and the view.
 * @returns The panel.
 */
export function ProgramsPanel({ programs, advanced }: ProgramsPanelProps) {
  const section = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const shown = advanced ? programs.programs : programs.programs.slice(0, simpleCount);
  const most = Math.max(1, ...programs.programs.map((program) => program.memoryBytes ?? 0));
  const biggest = programs.programs.slice(0, colors.length);

  useHashPulse("host-programs", section, true);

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
          whose memory keeps growing is the one to look at when the host runs short of memory.
        </PanelName>
        <span>
          {advanced ? `the ${shown.length} biggest` : `the ${shown.length} biggest of ${programs.programs.length}`}
        </span>
      </div>
      <table className="route-table programs-table">
        <thead>
          <tr>
            <th scope="col">Program</th>
            <th scope="col">Memory</th>
            <th scope="col" className="number">
              CPU
            </th>
            <th scope="col" className="number">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((program) => (
            <ProgramRow
              key={program.name}
              program={program}
              most={most}
              advanced={advanced}
              opened={opened === program.name}
              onOpen={() => setOpened(opened === program.name ? null : program.name)}
            />
          ))}
        </tbody>
        {advanced && programs.othersCount > 0 && (
          <tfoot>
            <tr>
              <th scope="row">
                Everything else ({programs.othersCount} {programs.othersCount === 1 ? "program" : "programs"})
              </th>
              <td data-label="Memory">{formatAmount(programs.othersMemoryBytes)}</td>
              <td />
              <td />
            </tr>
          </tfoot>
        )}
      </table>
      {advanced && biggest.length > 0 && (
        <LineChart
          title="Memory per program"
          format={(value) => formatAmount(value)}
          series={biggest.map((program, at) => ({
            line: program.memory,
            color: colors[at] ?? "var(--muted)",
            name: program.name,
          }))}
        />
      )}
      {!advanced && programs.programs.length > simpleCount && (
        <p className="metric-more">The Advanced view lists every program and charts their memory.</p>
      )}
    </section>
  );
}

/** One program: its name, a bar of its memory against the biggest, and its figures; Advanced opens its lines. */
function ProgramRow({
  program,
  most,
  advanced,
  opened,
  onOpen,
}: {
  program: HostProgram;
  most: number;
  advanced: boolean;
  opened: boolean;
  onOpen: () => void;
}) {
  const growth = program.memoryChangeBytes ?? 0;
  const grew = growth > 256 * 1024 * 1024;

  return (
    <>
      <tr>
        <th scope="row">
          {advanced ? (
            <button type="button" className="programs-name" aria-expanded={opened} onClick={onOpen}>
              {program.name}
            </button>
          ) : (
            program.name
          )}
          {program.processes !== null && program.processes > 1 && <small> ({program.processes})</small>}
        </th>
        <td data-label="Memory">
          <span className="programs-bar" aria-hidden="true">
            <i style={{ width: `${((program.memoryBytes ?? 0) / most) * 100}%` }} />
          </span>
          {formatAmount(program.memoryBytes)}
        </td>
        <td data-label="CPU" className="number">
          {program.cpuRatio === null ? "—" : formatShare(program.cpuRatio)}
        </td>
        <td data-label="Change" className={grew ? "number programs-grew" : "number"}>
          {program.memoryChangeBytes === null ? "—" : `${growth >= 0 ? "+" : ""}${formatAmount(growth)}`}
        </td>
      </tr>
      {advanced && opened && (
        <tr className="programs-lines">
          <td colSpan={4}>
            <LineChart
              title={`${program.name}: memory`}
              format={(value) => formatAmount(value)}
              series={[{ line: program.memory, color: "var(--accent)", name: "Memory", filled: true }]}
            />
            <LineChart
              title={`${program.name}: CPU`}
              max={1}
              format={formatShare}
              series={[{ line: program.cpu, color: "var(--info-fg)", name: "CPU" }]}
            />
          </td>
        </tr>
      )}
    </>
  );
}
