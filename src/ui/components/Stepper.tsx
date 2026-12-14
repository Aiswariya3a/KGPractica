import { CheckIcon } from "../icons";

/** Numbered steps of a setup flow. Each step's state is written out, not shown by color only. */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="setup-steps" aria-label="Setup steps">
      {steps.map((label, i) => {
        const state = i < current ? "done" : i === current ? "current" : "upcoming";
        return (
          <li
            key={label}
            className={`setup-steps-step is-${state}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="setup-steps-dot" aria-hidden="true">
              {state === "done" ? <CheckIcon /> : i + 1}
            </span>
            <span className="setup-steps-label">
              {label}
              <span className="visually-hidden">
                {state === "done" ? ", done" : state === "current" ? ", current step" : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
