import { CoderWorkspace } from "../coder/CoderWorkspace";
import type { CoderData } from "../coder/CoderWorkspace";
import type { CodeLanguage } from "../coder/CodeEditor";
import { common, optStr, str } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { parseTests } from "../../runtime/harness";

function isLanguage(value: string | null): value is CodeLanguage {
  return value === "python" || value === "sql" || value === "c";
}

function parse(data: unknown): CoderData | null {
  const c = common(data);
  if (!c) return null;
  const language = str(c.raw, "language");
  const starterCode = str(c.raw, "starter_code");
  const tests = parseTests(c.raw.tests);
  if (!isLanguage(language) || starterCode === null || !tests || tests.length === 0) return null;
  const dataset = optStr(c.raw, "dataset");
  return { id: c.id, language, starterCode, tests, ...(dataset ? { dataset } : {}) };
}

function CodeActivity(props: RendererProps<CoderData>) {
  return <CoderWorkspace {...props} />;
}

function DebuggingActivity(props: RendererProps<CoderData>) {
  return <CoderWorkspace {...props} debugging />;
}

export const codeEditor = defineRenderer({
  type: "code-editor",
  version: 1,
  parse,
  Component: CodeActivity,
  ownsSubmit: true,
});
export const debugging = defineRenderer({
  type: "debugging",
  version: 1,
  parse,
  Component: DebuggingActivity,
  ownsSubmit: true,
});
