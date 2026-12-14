import { CoderWorkspace } from "../coder/CoderWorkspace";
import type { CoderData } from "../coder/CoderWorkspace";
import { common, optStr, str } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { parseTests } from "../../runtime/harness";

/** One step of the course's guided project (ADR-0022). */
export interface ProjectStepData extends CoderData {
  step: number;
  learn: string | null;
}

function parse(data: unknown): ProjectStepData | null {
  const c = common(data);
  if (!c) return null;
  const language = str(c.raw, "language");
  // The app fills in the code this step continues from (the learner's previous step).
  const starterCode = str(c.raw, "starter_code") ?? "";
  const tests = parseTests(c.raw.tests);
  const step = c.raw.step;
  if (
    (language !== "python" && language !== "c") ||
    !tests ||
    tests.length === 0 ||
    typeof step !== "number" ||
    !Number.isInteger(step) ||
    step < 1
  ) {
    return null;
  }
  return { id: c.id, language, starterCode, tests, step, learn: optStr(c.raw, "learn") ?? null };
}

function ProjectStepActivity(props: RendererProps<ProjectStepData>) {
  const { data, idPrefix } = props;
  return (
    <div className="project-step">
      <p className="project-step-note">
        Step {data.step} of your project.{" "}
        {data.step > 1
          ? "Your code from the step before is already here: add to it."
          : "Start your project here."}
      </p>
      {data.learn && (
        <section className="project-learn" aria-labelledby={`${idPrefix}-learn`}>
          <h3 id={`${idPrefix}-learn`}>Learn</h3>
          <LessonMarkdown markdown={data.learn} />
        </section>
      )}
      <h3 className="project-build-title">Build</h3>
      <CoderWorkspace {...props} />
    </div>
  );
}

export const projectStep = defineRenderer({
  type: "project-step",
  version: 1,
  parse,
  Component: ProjectStepActivity,
  ownsSubmit: true,
});
