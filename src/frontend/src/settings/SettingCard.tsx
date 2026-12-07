import type { Setting } from "../api/types";
import { SettingField, type SettingEdit } from "./SettingField";

/** Props for {@link SettingCard}. */
interface SettingCardProps {
  /** The card's name, such as "Error rate". */
  group: string;
  /** The card's settings, in order. */
  settings: Setting[];
  /** Unsaved edits by key. */
  edits: Map<string, SettingEdit>;
  /** Problems from the last review, by key. */
  problems: Map<string, string>;
  /** Whether to mark advanced settings, as when a search shows them in the Simple view. */
  tagAdvanced: boolean;
  /** Called with a setting's new edit. */
  onEdit: (key: string, edit: SettingEdit) => void;
}

/** The value a setting has now, with its edit applied, as a number; null when it has none. */
function numberOf(setting: Setting | undefined, edits: Map<string, SettingEdit>): number | null {
  if (!setting) {
    return null;
  }

  const edit = edits.get(setting.key);
  const value = edit === undefined ? setting.value : edit === null ? setting.default : edit;
  const number = Number(value);

  return value === null || !Number.isFinite(number) ? null : number;
}

/** The alert levels a rule's thresholds are set for (ADR 0061), the mildest first. */
const levelOrder = ["Advice", "Warning", "Critical"] as const;

/** One level of a rule. */
type Level = (typeof levelOrder)[number];

/** A rule's threshold settings by level, found by their key, such as `Veyra:Alerting:ErrorRate:WarningRatio`. */
const levelKey = /:(Advice|Warning|Critical)([A-Z][A-Za-z]*)$/;

/**
 * The threshold settings of a rule's card, the mildest level first, all in one unit: the levels its scale draws.
 *
 * @param settings - The card's settings.
 * @returns The levels with their settings and the unit word of their keys, such as `Ratio` or `Days`.
 */
function thresholdLevels(settings: Setting[]): { level: Level; unit: string; setting: Setting }[] {
  const found = settings.flatMap((setting) => {
    const match = levelKey.exec(setting.key);

    return match ? [{ level: match[1] as Level, unit: match[2] ?? "", setting }] : [];
  });
  const unit = found[0]?.unit;

  return found
    .filter((one) => one.unit === unit)
    .sort((a, b) => levelOrder.indexOf(a.level) - levelOrder.indexOf(b.level));
}

/**
 * A card of settings that belong together, such as one alert rule. A rule's switch sits in the header; its advice,
 * warning, and critical levels are drawn on a scale (VEY-31 mockups, ADR 0061): green where all is well, then blue
 * advice, amber warning, and red critical. For days left, such as a disk filling, the scale runs the other way.
 */
export function SettingCard({ group, settings, edits, problems, tagAdvanced, onEdit }: SettingCardProps) {
  const toggle = settings.find((setting) => setting.kind === "Switch" && setting.label === "On");
  const fields = settings.filter((setting) => setting !== toggle);
  const levels = thresholdLevels(settings);
  const first = levels[0];

  return (
    <section className="settings-card" aria-label={group}>
      <header>
        <h3>{group}</h3>
        {toggle && (
          <SettingField
            setting={toggle}
            edit={edits.get(toggle.key)}
            problem={problems.get(toggle.key) ?? null}
            onEdit={(edit) => onEdit(toggle.key, edit)}
          />
        )}
      </header>
      {levels.length >= 2 && first && (
        <ThresholdScale
          levels={levels.map((level) => ({
            level: level.level,
            value: numberOf(level.setting, edits),
            was: edits.has(level.setting.key) ? numberOf(level.setting, new Map()) : null,
          }))}
          lowerIsWorse={first.unit === "Days"}
          ratio={first.setting.kind === "Ratio"}
          unit={first.setting.unit ?? ""}
        />
      )}
      <div className="settings-fields">
        {fields.map((setting) => (
          <SettingField
            key={setting.key}
            setting={setting}
            edit={edits.get(setting.key)}
            problem={problems.get(setting.key) ?? null}
            tagAdvanced={tagAdvanced}
            onEdit={(edit) => onEdit(setting.key, edit)}
          />
        ))}
      </div>
    </section>
  );
}

/** Props for {@link ThresholdScale}. */
interface ThresholdScaleProps {
  /** The rule's levels, the mildest first: each with its value as configuration stores it, and before an edit. */
  levels: { level: Level; value: number | null; was: number | null }[];
  /** Whether a lower value is worse, as for days left; the scale then runs from red at zero to green. */
  lowerIsWorse: boolean;
  /** Whether the levels are ratios, shown as percentages. */
  ratio: boolean;
  /** The unit of the tick labels. */
  unit: string;
}

/** The levels of a rule on one scale. It repeats the fields beside it, so screen readers skip it. */
function ThresholdScale({ levels, lowerIsWorse, ratio, unit }: ThresholdScaleProps) {
  const known = levels.flatMap(({ level, value, was }) => (value === null ? [] : [{ level, value, was }]));

  if (known.length < 2) {
    return null;
  }

  const factor = ratio ? 100 : 1;
  const highest = Math.max(...known.map(({ value, was }) => Math.max(value, was ?? 0)));
  // Room above the highest level to see where it sits, but a percentage never runs past 100 %.
  const room = Math.max(ratio ? 10 : 5, Math.ceil((highest * factor * 1.6) / 5) * 5);
  const top = ratio ? Math.min(100, room) : room;
  const share = (value: number) => Math.min(100, ((value * factor) / top) * 100);
  const at = (value: number) => `${share(value)}%`;
  const ticks = [0, 1, 2, 3, 4, 5].map((step) => (top / 5) * step);
  // The track from zero up: well, then each level from its threshold, the worst last; or for days left the worst
  // first, from zero, and well last.
  const ascending = lowerIsWorse ? [...known].reverse() : known;
  const bands = lowerIsWorse
    ? [...ascending.map((one) => one.level.toLowerCase()), "ok"]
    : ["ok", ...ascending.map((one) => one.level.toLowerCase())];
  const edges = [0, ...ascending.map((one) => share(one.value)), 100];

  return (
    <div className="threshold-scale" aria-hidden="true">
      <div className="threshold-track">
        {bands.map((band, index) => (
          <i
            key={band}
            className={band}
            style={{ width: `${Math.max(0, (edges[index + 1] ?? 100) - (edges[index] ?? 0))}%` }}
          />
        ))}
      </div>
      {known.map(({ level, was }) =>
        was === null ? null : (
          <span key={`was-${level}`} className={`threshold-was ${level.toLowerCase()}`} style={{ left: at(was) }} />
        ),
      )}
      {known.map(({ level, value, was }) => (
        <span
          key={level}
          className={`threshold-handle ${level.toLowerCase()}${was !== null ? " edited" : ""}`}
          style={{ left: at(value) }}
        />
      ))}
      {ticks.map((tick) => (
        <span key={tick} className="threshold-tick" style={{ left: `${(tick / top) * 100}%` }}>
          {Number(tick.toPrecision(3))} {unit}
        </span>
      ))}
    </div>
  );
}
