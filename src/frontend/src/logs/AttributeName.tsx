import { useViewMode } from "../ui/ViewToggle";
import { attributeLabel } from "./attributeNames";
import "./attributeName.css";

/** Props for {@link AttributeName}. */
export interface AttributeNameProps {
  /** The attribute's key as the record carries it, such as `code.function.name`. */
  name: string;
}

/**
 * An attribute's name in plain words (VEY-94), such as "Function" for `code.function.name`. The key itself shows on
 * hover, and under the name in the Advanced view, where people write queries with it.
 *
 * @param props - The attribute's key.
 * @returns The name, for a list's term.
 */
export function AttributeName({ name }: AttributeNameProps) {
  const [mode] = useViewMode();
  const label = attributeLabel(name);
  const renamed = label !== name;

  return (
    <span className="attr-name" title={renamed ? name : undefined}>
      {label}
      {renamed && mode === "advanced" && <code className="attr-key">{name}</code>}
    </span>
  );
}
