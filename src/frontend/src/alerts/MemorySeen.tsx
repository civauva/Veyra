import type { MemoryDetails } from "../api/types";
import { FixSteps } from "../ui/FixSteps";
import { flagWords, memorySize, passingMoment } from "./memoryWords";
import "./memorySeen.css";

/** Props for {@link MemorySeen}. */
interface MemorySeenProps {
  /** What Veyra saw over the alert's last day. */
  memory: MemoryDetails;
}

const megabyte = 1024 * 1024;

/**
 * What Veyra saw of a database server's machine and memory over a low-memory alert's last day (VEY-106), the same in
 * every look: the free memory, how often and how long the machine signalled, SQL Server's memory, and its max server
 * memory, with a sentence that tells a passing moment from a machine short of memory, and the statements that leave
 * the machine room when SQL Server may take it all.
 *
 * @param props - What Veyra saw.
 * @returns The figures, the sentence, and the fix.
 */
export function MemorySeen({ memory }: MemorySeenProps) {
  const flag = flagWords(memory);
  const passing = passingMoment(memory);
  const maxWords =
    memory.maxServerMemoryMegabytes !== null
      ? memorySize(memory.maxServerMemoryMegabytes * megabyte)
      : memory.maxServerMemoryRead
        ? "Not set"
        : "Not read";
  const maxNote =
    memory.maxServerMemoryMegabytes === null && memory.maxServerMemoryRead
      ? `SQL Server may take all ${memory.machineBytes === null ? "the memory" : memorySize(memory.machineBytes)}`
      : memory.maxServerMemoryRead
        ? "the most SQL Server takes"
        : "the configuration is read hourly";

  return (
    <div className="memory-seen">
      <dl className="memory-figures">
        <div>
          <dt>Free memory</dt>
          <dd>
            {memory.freeBytes === null ? "—" : memorySize(memory.freeBytes)}
            {memory.machineBytes !== null && <small> of {memorySize(memory.machineBytes)}</small>}
          </dd>
          <dd className="memory-note">
            {memory.freeLowestBytes === null ? "not sent" : `lowest ${memorySize(memory.freeLowestBytes)} today`}
          </dd>
        </div>
        <div>
          <dt>Low-memory signal</dt>
          <dd>{flag.value}</dd>
          <dd className="memory-note">{flag.note}</dd>
        </div>
        <div>
          <dt>SQL Server holds</dt>
          <dd>{memory.committedBytes === null ? "—" : memorySize(memory.committedBytes)}</dd>
          <dd className="memory-note">
            {memory.targetBytes === null
              ? "its target is not sent"
              : memory.targetLowestBytes !== null && memory.targetLowestBytes < memory.targetBytes * 0.9
                ? `aims for ${memorySize(memory.targetBytes)}, cut to ${memorySize(memory.targetLowestBytes)} when signalled`
                : `aims for ${memorySize(memory.targetBytes)}`}
          </dd>
        </div>
        <div>
          <dt>Max server memory</dt>
          <dd>{maxWords}</dd>
          <dd className="memory-note">{maxNote}</dd>
        </div>
      </dl>
      {passing !== null && (
        <p className="memory-verdict">
          {passing
            ? "The signal came and went within moments while at least a tenth of the memory stayed free: SQL Server " +
              "trimmed its caches for a moment, and nothing needs you unless it lasts."
            : "The machine stayed short of memory for minutes at a time: find what uses it, and leave Windows room. " +
              "With the machine watched (Watch machine on the server's page), its host page lists the programs by " +
              "memory and which grew."}
        </p>
      )}
      {memory.script && memory.suggestedMaxMegabytes !== null && (
        <FixSteps
          steps={[
            {
              text:
                `Set max server memory to ${memorySize(memory.suggestedMaxMegabytes * megabyte)}, so Windows and ` +
                "other programs keep room and SQL Server never has to give memory back in a hurry.",
              script: memory.script,
            },
          ]}
        />
      )}
    </div>
  );
}
