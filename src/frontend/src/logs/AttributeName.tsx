import { useViewMode } from "../ui/ViewToggle";
import { attributeLabel } from "./attributeNames";
import "./attributeName.css";

/** Props for {@link AttributeName}. */
export interface AttributeNameProps {
  /** The attribute's key as the record carries it, such as `code.function.name`. */
  name: string;
  /** Other keys that carry the same value, shown with it as one row (VEY-117), such as `Route` beside `http.route`. */
  also?: string[];
}

/**
 * An attribute's name in plain words (VEY-94), such as "Function" for `code.function.name`. The key itself shows on
 * hover, and under the name in the Advanced view, where people write queries with it; so do the other keys of a row
 * that several keys share.
 *
 * @param props - The attribute's key, and the others that share its row.
 * @returns The name, for a list's term.
 */
export function AttributeName({ name, also = [] }: AttributeNameProps) {
  const [mode] = useViewMode();
  const label = attributeLabel(name);
  const keys = [name, ...also];
  const shown = keys.filter((key) => key !== label);

  return (
    <span className="attr-name" title={shown.length > 0 ? keys.join(", ") : undefined}>
      {label}
      {mode === "advanced" &&
        shown.map((key) => (
          <code key={key} className="attr-key">
            {key}
          </code>
        ))}
    </span>
  );
}
