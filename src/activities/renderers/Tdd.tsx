import { TddWorkspace } from "../coder/TddWorkspace";
import type { TddData } from "../coder/TddWorkspace";
import { common, isObj, optStr, str } from "../guards";
import { defineRenderer } from "../registry";

function parse(data: unknown): TddData | null {
  const c = common(data);
  if (!c || c.raw.language !== "python") return null;
  const specification = str(c.raw, "specification");
  const starterTests = str(c.raw, "starter_tests");
  const starterCode = str(c.raw, "starter_code");
  if (
    specification === null ||
    starterTests === null ||
    starterCode === null ||
    !Array.isArray(c.raw.mutants)
  )
    return null;
  const mutants: TddData["mutants"] = [];
  for (const m of c.raw.mutants) {
    if (!isObj(m) || typeof m.id !== "string") return null;
    const description = optStr(m, "description");
    mutants.push({ id: m.id, ...(description ? { description } : {}) });
  }
  return {
    id: c.id,
    specification,
    starterTests,
    starterCode,
    mutants,
    refactor: c.raw.refactor !== false,
  };
}

export const tdd = defineRenderer({
  type: "tdd",
  version: 1,
  parse,
  Component: TddWorkspace,
  ownsSubmit: true,
});
