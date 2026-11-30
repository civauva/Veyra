import "./issues.css";

/** Props for {@link IssueTrend}. */
export interface IssueTrendProps {
  /** Errors in equal parts of the window, oldest first. */
  points: number[];
  /** What the trend is of, for its label. */
  label: string;
  /** Whether it takes its container's width, as on an issue's page. */
  large?: boolean;
}

/**
 * An issue's errors over the window as small bars (VEY-98): the server counts them per part of the window, so the bars
 * only scale them. Read aloud as the total and the busiest part.
 *
 * @param props - The counts and the label.
 * @returns The bars.
 */
export function IssueTrend({ points, label, large = false }: IssueTrendProps) {
  const most = Math.max(1, ...points);
  const total = points.reduce((sum, point) => sum + point, 0);

  return (
    <span
      className={large ? "issue-trend large" : "issue-trend"}
      role="img"
      aria-label={`${label}: ${total} errors, at most ${most} in one part`}
    >
      {points.map((point, at) => (
        <i
          key={at}
          style={{ height: `${Math.max(point > 0 ? 12 : 4, (point / most) * 100)}%` }}
          className={point > 0 ? "on" : undefined}
        />
      ))}
    </span>
  );
}
