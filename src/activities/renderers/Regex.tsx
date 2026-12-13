import { RegexWorkspace } from "../coder/RegexWorkspace";
import type { RegexData } from "../coder/RegexWorkspace";
import { common, isObj, optStr, strings } from "../guards";
import { defineRenderer } from "../registry";
import type { RegexFlag } from "../../runtime/regex/cases";

const FLAGS: readonly RegexFlag[] = ["ignore_case", "multiline", "dot_all", "verbose"];

function parse(data: unknown): RegexData | null {
  const c = common(data);
  if (!c) return null;
  const flavor = c.raw.flavor;
  if (flavor !== "python" && flavor !== "javascript") return null;
  const flags = strings(c.raw, "flags").filter((f): f is RegexFlag =>
    (FLAGS as readonly string[]).includes(f),
  );
  const rawGroups = Array.isArray(c.raw.groups) ? c.raw.groups : [];
  const groups: RegexData["groups"] = [];
  for (const g of rawGroups) {
    if (!isObj(g) || typeof g.input !== "string" || !Array.isArray(g.expected)) return null;
    groups.push({
      input: g.input,
      expected: g.expected.map((v) => (typeof v === "string" ? v : null)),
    });
  }
  return {
    id: c.id,
    flavor,
    flags,
    starterPattern: optStr(c.raw, "starter_pattern") ?? "",
    mustMatch: strings(c.raw, "must_match"),
    mustNotMatch: strings(c.raw, "must_not_match"),
    groups,
  };
}

export const regex = defineRenderer({
  type: "regex",
  version: 1,
  parse,
  Component: RegexWorkspace,
  ownsSubmit: true,
});
