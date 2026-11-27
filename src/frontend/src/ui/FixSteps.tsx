import type { FixStep } from "../api/types";
import { CommandBlock } from "./CommandBlock";
import "./fixSteps.css";

/** Props for {@link FixSteps}. */
interface FixStepsProps {
  /** The steps, in order. */
  steps: FixStep[];
}

/**
 * The steps that fix what a rule found (VEY-86), the same in every look: each a numbered marker beside its sentence,
 * and its script under the sentence, ready to copy, so a script never runs into the next step or the card's edge.
 */
export function FixSteps({ steps }: FixStepsProps) {
  return (
    <ol className="fix-steps">
      {steps.map((step, index) => (
        <li key={`${index}-${step.text}`}>
          <span className="fix-step-n" aria-hidden="true">
            {index + 1}
          </span>
          <div className="fix-step-body">
            <p>{step.text}</p>
            {step.script && <CommandBlock label={step.text} text={step.script} />}
          </div>
        </li>
      ))}
    </ol>
  );
}
