/** Props for {@link PickChip}. */
export interface PickChipProps {
  /** The pick in words, as `13:40–14:30 · 1–5 s · 1,284 requests`. */
  label: string;
  /** Takes the pick out, so the area below shows the whole range again. */
  onClear: () => void;
  /** Makes the pick's window the shared time range; the button is left out without it. */
  onUseAsRange?: () => void;
}

/**
 * The pick of an instrument, shown as a chip that clears it, with "Use as range" beside it (ADR 0058). The pick
 * filters the area below; only the button changes the shared time range, on purpose.
 */
export function PickChip({ label, onClear, onUseAsRange }: PickChipProps) {
  return (
    <span className="ins-pick" data-control="">
      <span className="ins-pick-chip">
        <span>{label}</span>
        <button type="button" data-control="" aria-label={`Clear the pick ${label}`} onClick={onClear}>
          ×
        </button>
      </span>
      {onUseAsRange && (
        <button type="button" className="ins-pick-range" data-control="" onClick={onUseAsRange}>
          Use as range
        </button>
      )}
    </span>
  );
}
