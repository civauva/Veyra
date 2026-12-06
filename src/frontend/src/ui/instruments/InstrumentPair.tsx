import type { ReactNode } from "react";

/** Props for {@link InstrumentPair}. */
export interface InstrumentPairProps {
  /** The two instruments that belong together, such as a heat map and its table, in reading order. */
  children: [ReactNode, ReactNode];
  /** How the room is shared side by side, as a CSS grid template; two equal columns when left out. */
  columns?: string;
}

/**
 * Two instruments that belong together (ADR 0058, full page): side by side from 1920 pixels, one below the other on
 * narrower screens. Each area names its pairs.
 */
export function InstrumentPair({ children, columns }: InstrumentPairProps) {
  return (
    <div className="ins-pair" style={columns ? { ["--ins-pair-columns" as string]: columns } : undefined}>
      {children[0]}
      {children[1]}
    </div>
  );
}
