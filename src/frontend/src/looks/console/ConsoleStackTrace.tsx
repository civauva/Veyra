import { useId, useState } from "react";

import { parseStackTrace, type StackFrame } from "../../logs/stackTrace";
import { ConsoleFrameCode, type ConsoleFrameCodeProps } from "./ConsoleFrameCode";

/** What a frame's code panel needs besides the frame: the record's service and commit, the window, and the search. */
export type FrameCodeContext = Omit<ConsoleFrameCodeProps, "frame">;

/** Props for {@link ConsoleStackTrace}. */
export interface ConsoleStackTraceProps {
  /** The trace as the record carries it. */
  text: string;
  /** A line not to repeat, such as the exception's type and message shown above the trace; null for none. */
  skip: string | null;
  /** The ID of the heading that names the trace. */
  labelledBy: string;
  /**
   * The record's service and commit, the window, and the search, so the service's own frames open the code around
   * them and how often it failed there (ADR 0034); without it the frames only show where they are.
   */
  code?: FrameCodeContext;
}

/**
 * A stack trace as frames (VEY-117): the service's own frames with their method and file and line, the framework's
 * frames between them folded into one line that opens them, and any other line, such as an inner exception, as text.
 * A frame of the service's own opens its code and how often the service failed there (ADR 0034). Nothing scrolls on
 * its own; the inspector scrolls.
 */
export function ConsoleStackTrace({ text, skip, labelledBy, code }: ConsoleStackTraceProps) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [opened, setOpened] = useState<number | null>(null);
  const parts = parseStackTrace(text).filter((part) => !(part.kind === "text" && part.text.trim() === skip));

  function toggle(index: number) {
    const next = new Set(open);

    if (!next.delete(index)) {
      next.add(index);
    }

    setOpen(next);
  }

  return (
    <ol className="cn-stack" aria-labelledby={labelledBy}>
      {parts.map((part, index) => {
        if (part.kind === "text") {
          return (
            <li key={index} className="cn-stack-text">
              {part.text}
            </li>
          );
        }

        if (part.kind === "frame") {
          return (
            <Frame
              key={index}
              frame={part}
              code={code}
              opened={opened === index}
              onToggle={() => setOpened(opened === index ? null : index)}
            />
          );
        }

        const shown = open.has(index);
        const count = part.frames.length;

        return (
          <li key={index} className="cn-stack-folded">
            <button type="button" aria-expanded={shown} onClick={() => toggle(index)}>
              <span aria-hidden="true">{shown ? "▾" : "▸"}</span> {count} framework {count === 1 ? "frame" : "frames"}
            </button>
            {shown && (
              <ol>
                {part.frames.map((frame, at) => (
                  <Frame key={at} frame={frame} />
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Props for {@link Frame}. */
interface FrameProps {
  /** The frame. */
  frame: StackFrame;
  /** What its code panel needs; without it, or for a framework frame, the place is only shown. */
  code?: FrameCodeContext;
  /** Whether its code panel is open. */
  opened?: boolean;
  /** Opens or closes its code panel. */
  onToggle?: () => void;
}

/**
 * One frame: the method with its type in front, faint namespace and arguments, and the file's name and line. A frame
 * of the service's own with a file and line opens the code around it.
 */
function Frame({ frame, code, opened = false, onToggle }: FrameProps) {
  const panelId = useId();
  const { space, name, args } = splitMethod(frame.method);
  const where = frame.file && `${baseName(frame.file)}${frame.line === null ? "" : `:${frame.line}`}`;
  const opens = Boolean(code && onToggle && frame.own && frame.file && frame.line !== null);

  return (
    <li className={frame.own ? "cn-stack-frame own" : "cn-stack-frame"}>
      <span className="cn-stack-method">
        {space && <span className="cn-stack-faint">{space}</span>}
        <b>{name || "(anonymous)"}</b>
        {args && <span className="cn-stack-faint">{args}</span>}
      </span>
      {where &&
        (opens ? (
          <button
            type="button"
            className="cn-stack-where"
            title={`${frame.file ?? ""}: the code around it, and how often it failed there`}
            aria-expanded={opened}
            aria-controls={panelId}
            onClick={onToggle}
          >
            {where}
          </button>
        ) : (
          <span className="cn-stack-where" title={frame.file ?? undefined}>
            {where}
          </span>
        ))}
      {opens && opened && code && (
        <div id={panelId} className="cn-stack-code">
          <ConsoleFrameCode frame={frame} {...code} />
        </div>
      )}
    </li>
  );
}

/**
 * Splits a method into its namespace, its type and name, and its arguments, so the part that says the most stands out.
 *
 * @param method - Such as `Shop.Payments.PspClient.AuthorizeAsync(Order order)`.
 * @returns `Shop.Payments.`, `PspClient.AuthorizeAsync`, and `(Order order)`.
 */
function splitMethod(method: string): { space: string; name: string; args: string } {
  const open = method.indexOf("(");
  const path = open < 0 ? method : method.slice(0, open);
  const args = open < 0 ? "" : method.slice(open);
  const steps = path.split(".");

  if (steps.length <= 2) {
    return { space: "", name: path, args };
  }

  return { space: `${steps.slice(0, -2).join(".")}.`, name: steps.slice(-2).join("."), args };
}

/** The file's name without its folders, for either kind of slash. */
function baseName(file: string): string {
  return file.split(/[\\/]/).at(-1) ?? file;
}
