/** A run of a message template's own words. */
export interface TemplateText {
  /** Always "text". */
  kind: "text";
  /** The words, with `{{` and `}}` read as single braces. */
  text: string;
}

/** A hole of a message template, which a property's value fills, as `{OrderId}` or `{@Order}`. */
export interface TemplateHole {
  /** Always "hole". */
  kind: "hole";
  /** The property's name, without the `@` or `$` before it and the alignment or format after it. */
  name: string;
  /** The hole as the template writes it, braces included. */
  raw: string;
}

/** One part of a message template. */
export type TemplatePart = TemplateText | TemplateHole;

/** A hole's inside: an optional `@` or `$`, the name, then an optional alignment and format. */
const holePattern = /^[@$]?([A-Za-z0-9_.]+)(?:,-?\d+)?(?::[^{}]*)?$/;

/**
 * Splits a message template into its words and its holes, as Serilog and Microsoft.Extensions.Logging write them
 * (ADR 0060 section 6): `{Name}`, `{@Name}`, `{$Name}`, `{Name,10}`, `{Name:0.00}`, and `{0}`. `{{` and `}}` are
 * braces; anything else in braces that is not a hole stays text, as the loggers print it.
 *
 * @param template - The template, as a line carries it.
 * @returns The parts, in order; neighbouring text is one part.
 */
export function templateParts(template: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let text = "";
  let index = 0;

  const flush = () => {
    if (text !== "") {
      parts.push({ kind: "text", text });
      text = "";
    }
  };

  while (index < template.length) {
    const character = template[index];
    const next = template[index + 1];

    if ((character === "{" && next === "{") || (character === "}" && next === "}")) {
      text += character;
      index += 2;
      continue;
    }

    if (character === "{") {
      const end = template.indexOf("}", index + 1);
      const inside = end === -1 ? null : template.slice(index + 1, end);
      const match = inside === null ? null : holePattern.exec(inside);

      if (match?.[1]) {
        flush();
        parts.push({ kind: "hole", name: match[1], raw: template.slice(index, end + 1) });
        index = end + 1;
        continue;
      }
    }

    text += character;
    index += 1;
  }

  flush();

  return parts;
}
