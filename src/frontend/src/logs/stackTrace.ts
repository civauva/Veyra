/*
 * Reads a stack trace into frames (VEY-117), so the inspector can show the service's own frames with their file and
 * line and fold the framework's frames away. It knows the shapes .NET, Java, JavaScript, and Python write; a line it
 * does not know stays as text, so nothing of the trace is lost.
 */

/** One frame: a method, and where it is when the trace says. */
export interface StackFrame {
  kind: "frame";
  /** The line as the trace wrote it, without its indent. */
  text: string;
  /** The method or function, as the trace names it; empty for an anonymous one. */
  method: string;
  /** The source file, as the trace names it, or null when the trace says none. */
  file: string | null;
  /** The line in the file, or null when the trace says none. */
  line: number | null;
  /** Whether the frame is the service's own code rather than its framework's or runtime's. */
  own: boolean;
  /**
   * The file's name and line as the trace writes them, such as `SettingsController.cs:line 161` or
   * `OrderService.java:42`: the phrase a `stack:` term finds other records by (ADR 0034). Null without a file and line.
   */
  place: string | null;
}

/** A line that is not a frame, such as the exception's type and message, or an inner exception. */
export interface StackText {
  kind: "text";
  /** The line as the trace wrote it. */
  text: string;
}

/** Framework frames next to each other, shown folded. */
export interface StackFolded {
  kind: "folded";
  /** The frames, in order. */
  frames: StackFrame[];
}

/** A part of a parsed trace, in the order the trace wrote it. */
export type StackPart = StackFrame | StackText | StackFolded;

/** .NET: `at Namespace.Type.Method(args) in C:\path\File.cs:line 161`, the location only with symbols. */
const dotnetFrame = /^at (.+?)(?: in (.+):line (\d+))?$/;

/** Java: `at com.shop.Type.method(Type.java:42)`, or `(Native Method)` and `(Unknown Source)`. */
const javaFrame = /^at ([\w$.<>/]+)\((?:([^:()]+):(\d+)|[^)]*)\)$/;

/** JavaScript: `at fn (/app/file.js:12:7)`, or `at /app/file.js:3:1` for an anonymous function. */
const scriptFrame = /^at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/;

/** Python: `File "/app/views.py", line 27, in place`. */
const pythonFrame = /^File "(.+)", line (\d+), in (.+)$/;

/**
 * .NET's line between the parts of an async call chain, which says nothing about the code. The line that ends an inner
 * exception does, so it stays as text.
 */
const asyncBoundary = /^--- End of stack trace from previous location( where exception was thrown)? ---$/;

/** Methods of the runtimes and the frameworks the services run on: not the service's own code. */
const frameworkMethods = [
  "System.",
  "Microsoft.",
  "lambda_method",
  "Npgsql.",
  "Grpc.",
  "Swashbuckle.",
  "Serilog.",
  "java.",
  "javax.",
  "jdk.",
  "sun.",
  "kotlin.",
  "org.springframework.",
  "org.apache.",
  "org.hibernate.",
  "io.netty.",
];

/** Files of the runtimes and of installed packages. */
const frameworkFile = /(node_modules|^node:|^internal\/|site-packages|dist-packages|[\\/]lib[\\/]python\d)/;

/**
 * Reads a stack trace into its lines, frames, and folded framework frames.
 *
 * @param text - The trace as the record carries it, such as `exception.stacktrace`.
 * @returns Its parts in order: text lines, the service's own frames, and runs of framework frames folded together.
 */
export function parseStackTrace(text: string): StackPart[] {
  const parts: StackPart[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();

    if (!line) {
      continue;
    }

    const frame = readFrame(line);

    if (frame === null) {
      parts.push({ kind: "text", text: raw.trimEnd() });
    } else if (frame.own) {
      parts.push(frame);
    } else {
      const last = parts.at(-1);

      if (last?.kind === "folded") {
        last.frames.push(frame);
      } else {
        parts.push({ kind: "folded", frames: [frame] });
      }
    }
  }

  return parts;
}

/**
 * Reads one trimmed line as a frame.
 *
 * @param line - The line without its indent.
 * @returns The frame, or null when the line is not one.
 */
function readFrame(line: string): StackFrame | null {
  if (asyncBoundary.test(line)) {
    return { kind: "frame", text: line, method: line, file: null, line: null, own: false, place: null };
  }

  const python = pythonFrame.exec(line);

  if (python) {
    return frameOf(line, python[3] ?? "", python[1] ?? null, python[2]);
  }

  const java = javaFrame.exec(line);

  if (java) {
    return frameOf(line, java[1] ?? "", java[2] ?? null, java[3]);
  }

  const script = scriptFrame.exec(line);

  // A .NET frame ends in a parenthesis or a line number, never in `:line:column`, so the order of the checks is safe.
  if (script && !line.includes(":line ")) {
    return frameOf(line, script[1] ?? "", script[2] ?? null, script[3]);
  }

  const dotnet = dotnetFrame.exec(line);

  if (dotnet) {
    return frameOf(line, dotnet[1] ?? "", dotnet[2] ?? null, dotnet[3]);
  }

  return null;
}

/**
 * A frame from what a pattern read, judged the service's own or its framework's.
 *
 * @param text - The line.
 * @param method - The method, or empty.
 * @param file - The file, or null.
 * @param line - The line number as text, or undefined.
 * @returns The frame.
 */
function frameOf(text: string, method: string, file: string | null, line: string | undefined): StackFrame {
  const framework =
    frameworkMethods.some((prefix) => method.startsWith(prefix)) || (file !== null && frameworkFile.test(file));
  const own = !framework;
  const number = line === undefined ? null : Number(line);

  return { kind: "frame", text, method, file, line: number, own, place: placeOf(text, file, line) };
}

/**
 * The file's name and line as the frame's text writes them, from the name up to the line number, so the phrase finds
 * the same frame in other records whatever folder the build ran in.
 *
 * @param text - The frame's text.
 * @param file - Its file, or null.
 * @param line - Its line as text, or undefined.
 * @returns The phrase, or null without a file and line.
 */
function placeOf(text: string, file: string | null, line: string | undefined): string | null {
  if (file === null || line === undefined) {
    return null;
  }

  const name = file.split(/[\\/]/).at(-1) ?? file;
  const start = text.lastIndexOf(name);

  if (start < 0) {
    return null;
  }

  const end = text.indexOf(line, start + name.length);

  return end < 0 ? null : text.slice(start, end + line.length);
}
