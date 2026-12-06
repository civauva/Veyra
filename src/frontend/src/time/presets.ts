/** The ranges ending now that every screen offers (ADR 0022), by the name the address and the API give them. */
export type PresetName = "15m" | "1h" | "6h" | "24h" | "7d" | "30d";

/**
 * Each preset's length in milliseconds: the one table the shell's time, the metrics' ranges, and the Log Explorer
 * count a window back from now with.
 */
export const presetLengthMs: Readonly<Record<PresetName, number>> = {
  "15m": 15 * 60_000,
  "1h": 3_600_000,
  "6h": 6 * 3_600_000,
  "24h": 24 * 3_600_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

/**
 * The window a preset covers at an instant: it ends then.
 *
 * @param preset - The preset.
 * @param now - The instant, in milliseconds since the epoch.
 * @returns Its start and end, as ISO instants.
 */
export function presetWindow(preset: PresetName, now: number): { from: string; to: string } {
  return { from: new Date(now - presetLengthMs[preset]).toISOString(), to: new Date(now).toISOString() };
}
