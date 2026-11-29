import { engineName, serverName, type Subject } from "./ruleWords";

/** A headline in its two parts: what it is about, and what happened to it. */
export interface HeadlineParts {
  /** The kind of thing, such as `SQL Server`, `Service`, or `Host`, which the headline shows dimmed. */
  kind: string;
  /** Its name, with the database or the host it belongs to, such as `sql-prod-01 · shop`. */
  name: string;
  /** What happened, as a sentence that starts with a capital, such as `The machine has memory again`. */
  event: string;
}

/** The kind of thing a subject is, and its name, as a headline's first line says them. */
function subjectWords(subject: Subject): { kind: string; name: string } {
  switch (subject.kind) {
    case "database": {
      const [engine = "", ...server] = subject.name.split(" ");
      const name = server.join(" ");

      return { kind: engineName(engine), name: subject.part ? `${name} · ${subject.part}` : name };
    }
    case "container":
      return { kind: "Container", name: subject.part ? `${subject.name} on ${subject.part}` : subject.name };
    case "host":
      return { kind: "Host", name: subject.name };
    default:
      return { kind: "Service", name: subject.name };
  }
}

/** The sentence with a capital first letter. */
function capital(sentence: string): string {
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/**
 * Splits a headline into what it is about and what happened (VEY-90), so a screen shows them on two lines: the subject
 * above, its kind dimmed and its name strong, and the event below in bold. A title such as `SQL Server sql-prod-01:
 * the machine is low on memory` loses its subject before the colon; one that starts with the name, such as
 * `payments-gateway logs 21.6% errors`, loses the name; any other keeps its words.
 *
 * @param title - The headline as one sentence.
 * @param subject - What it is about.
 * @returns The kind, the name, and the event.
 */
export function headlineParts(title: string, subject: Subject): HeadlineParts {
  const { kind, name } = subjectWords(subject);
  const prefixes = [`${serverName(subject.name)}: `, `${kind} ${name}: `, `${subject.name}: `, `${subject.name} `];
  const prefix = prefixes.find((one) => title.startsWith(one));

  return { kind, name, event: capital(prefix ? title.slice(prefix.length) : title) };
}
