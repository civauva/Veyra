import { Fragment } from "react";

/** Props for {@link Breakable}. */
export interface BreakableProps {
  /** The text, such as a class name, a route, or an ID. */
  text: string;
}

/**
 * A long name that may wrap after its dots, slashes, colons, and underscores, and nowhere else, so
 * `VPower2.API.Controllers.CronJobsController` breaks between its parts and never inside a word (VEY-203). The breaks
 * are `<wbr>`, which a copy leaves out.
 *
 * @param props - The text.
 */
export function Breakable({ text }: BreakableProps) {
  const parts = text.split(/(?<=[./:_])(?=.)/);

  return (
    <>
      {parts.map((part, index) => (
        // The parts of one text never move, so their place is their key.
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}
