import { CoderWorkspace } from "../coder/CoderWorkspace";
import type { CoderData } from "../coder/CoderWorkspace";
import { common, isObj, optStr, str } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { parseTests } from "../../runtime/harness";

/** One step of the course's guided project (ADR-0022). */
export interface ProjectStepData extends CoderData {
  step: number;
  learn: string | null;
  project: NonNullable<CoderData["project"]>;
}

function stringMap(value: unknown): Record<string, string> | null {
  if (value === undefined) return {};
  if (!isObj(value)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== "string") return null;
    out[k] = v;
  }
  return out;
}

function projectFiles(value: unknown): { path: string; content: string }[] | null {
  if (!Array.isArray(value)) return null;
  const out: { path: string; content: string }[] = [];
  for (const f of value) {
    if (!isObj(f) || typeof f.path !== "string" || typeof f.content !== "string") return null;
    out.push({ path: f.path, content: f.content });
  }
  return out;
}

function parse(data: unknown): ProjectStepData | null {
  const c = common(data);
  if (!c) return null;
  // The app adds the project's language, entry file and folder at this step.
  const language = str(c.raw, "language");
  const entry = str(c.raw, "entry");
  const files = projectFiles(c.raw.project_files);
  const stepFiles = stringMap(c.raw.files);
  const tests = parseTests(c.raw.tests);
  const step = c.raw.step;
  const webApp = optStr(c.raw, "web_app");
  if (
    (language !== "python" && language !== "c") ||
    entry === null ||
    !files ||
    !files.some((f) => f.path === entry) ||
    !stepFiles ||
    !tests ||
    tests.length === 0 ||
    typeof step !== "number" ||
    !Number.isInteger(step) ||
    step < 1
  ) {
    return null;
  }
  return {
    id: c.id,
    language,
    starterCode: "",
    tests,
    step,
    learn: optStr(c.raw, "learn") ?? null,
    project: {
      entry,
      files,
      stepFiles,
      ...(language === "python" && webApp ? { webApp } : {}),
    },
  };
}

function ProjectStepActivity(props: RendererProps<ProjectStepData>) {
  const { data, idPrefix } = props;
  const added = Object.keys(data.project.stepFiles);
  return (
    <div className="project-step">
      <p className="project-step-note">
        Step {data.step} of your project.{" "}
        {data.step > 1
          ? "Your files from the steps before are here: add to them."
          : "Start your project here."}
        {added.length > 0 && ` This step adds: ${added.join(", ")}.`}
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
