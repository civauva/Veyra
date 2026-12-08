import { useEffect } from "react";

import { assistantActions, useAssistant } from "./assistantStore";
import { AssistantIcon } from "./AssistantIcon";
import { assistantButtonId } from "./AssistantPanel";

/** Props for {@link AssistantButton}. */
export interface AssistantButtonProps {
  /** The look's class for an icon button in its top bar, such as `cn-icon`. */
  className: string;
}

/** Whether a key press lands in a field, where letters are text and not shortcuts. */
function typing(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;

  return target !== null && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * The Assistant's one icon in the top bar (ADR 0070), with its tooltip: it opens and closes the panel, as does the
 * key A from anywhere but a field.
 *
 * @param props - The look's class for it.
 */
export function AssistantButton({ className }: AssistantButtonProps) {
  const { open } = useAssistant();

  useEffect(() => {
    function keyed(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event) || event.key.toLowerCase() !== "a") {
        return;
      }

      event.preventDefault();
      assistantActions.setOpen(!open);
    }

    document.addEventListener("keydown", keyed);

    return () => document.removeEventListener("keydown", keyed);
  }, [open]);

  return (
    <button
      id={assistantButtonId}
      type="button"
      className={open ? `${className} as-button-top on` : `${className} as-button-top`}
      aria-label="Assistant"
      aria-pressed={open}
      title="Assistant (A): what this page shows, and what to do"
      onClick={() => assistantActions.setOpen(!open)}
    >
      <AssistantIcon size={16} />
    </button>
  );
}
