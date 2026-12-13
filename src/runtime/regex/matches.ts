import type { RuntimeClient } from "../client";
import { CASE_FILE } from "./cases";
import type { RegexFlag } from "./cases";

/** viz:regex@1: every match in each sample, with capture-group spans. */
export interface MatchCase {
  mode: "matches";
  pattern: string;
  flags: RegexFlag[];
  samples: string[];
}

export interface Match {
  /** UTF-16 offsets into the sample, like JavaScript string indices. */
  start: number;
  end: number;
  groups: ([number, number] | null)[];
}

export interface SampleMatches {
  matches: Match[];
  /** More than MAX_MATCHES matches; only the first are listed. */
  more: boolean;
}

export interface MatchesRun {
  error?: string;
  samples: SampleMatches[];
}

export const MAX_MATCHES = 100;

/** Python flavor: positions are code points; the app converts them to UTF-16. */
export const PYTHON_MATCHES_PROGRAM = String.raw`
import json, re
case = json.load(open("case.json", encoding="utf-8"))
FLAGS = {"ignore_case": re.IGNORECASE, "multiline": re.MULTILINE, "dot_all": re.DOTALL, "verbose": re.VERBOSE}
flags = 0
for name in case["flags"]:
    flags |= FLAGS[name]
try:
    rx = re.compile(case["pattern"], flags)
except re.error as e:
    print(json.dumps({"error": str(e), "samples": []}))
    raise SystemExit(0)
samples = []
for text in case["samples"]:
    found = []
    more = False
    for m in rx.finditer(text):
        if len(found) >= 100:
            more = True
            break
        found.append({"start": m.start(), "end": m.end(),
                      "groups": [None if m.start(i) == -1 else [m.start(i), m.end(i)] for i in range(1, rx.groups + 1)]})
    samples.append({"matches": found, "more": more})
print(json.dumps({"samples": samples}))
`;

const JS_FLAGS: Record<RegexFlag, string> = {
  ignore_case: "i",
  multiline: "m",
  dot_all: "s",
  verbose: "",
};

/** JavaScript flavor, run inside the regex worker. */
export function evaluateMatchesJs(c: MatchCase): MatchesRun {
  if (c.flags.includes("verbose"))
    return { error: "JavaScript patterns don't support the verbose flag", samples: [] };
  let rx: RegExp;
  try {
    rx = new RegExp(c.pattern, `${c.flags.map((f) => JS_FLAGS[f]).join("")}gdu`);
  } catch (e: unknown) {
    return { error: e instanceof Error ? e.message : "invalid pattern", samples: [] };
  }
  return {
    samples: c.samples.map((text) => {
      const matches: Match[] = [];
      let more = false;
      for (const m of text.matchAll(rx)) {
        if (matches.length >= MAX_MATCHES) {
          more = true;
          break;
        }
        const indices = m.indices ?? [];
        const [start, end] = indices[0] ?? [m.index, m.index + m[0].length];
        matches.push({
          start,
          end,
          groups: indices.slice(1).map((span) => (span ? [span[0], span[1]] : null)),
        });
      }
      return { matches, more };
    }),
  };
}

/** Code-point offset → UTF-16 offset (Python counts code points). */
export function utf16Offset(text: string, codePoints: number): number {
  return Array.from(text).slice(0, codePoints).join("").length;
}

function isRun(v: unknown): v is MatchesRun {
  return typeof v === "object" && v !== null && Array.isArray((v as { samples?: unknown }).samples);
}

export async function findMatches(
  client: RuntimeClient,
  c: MatchCase,
  python: boolean,
  timeoutMs = 3000,
): Promise<MatchesRun> {
  const r = await client.run(
    {
      source: python ? PYTHON_MATCHES_PROGRAM : "",
      stdin: "",
      files: { [CASE_FILE]: JSON.stringify(c) },
    },
    { timeoutMs },
  );
  if (r.timed_out)
    return {
      error: "The pattern took too long on these samples (it probably backtracks too much).",
      samples: [],
    };
  let parsed: unknown;
  try {
    parsed = JSON.parse(r.stdout.trim().split("\n").at(-1) ?? "");
  } catch {
    return { error: r.stderr.trim() || "The matches could not be found.", samples: [] };
  }
  if (!isRun(parsed)) return { error: "The matches could not be found.", samples: [] };
  if (!python || parsed.error !== undefined) return parsed;
  return {
    samples: parsed.samples.map((s, i) => {
      const text = c.samples[i] ?? "";
      const at = (cp: number) => utf16Offset(text, cp);
      return {
        more: s.more,
        matches: s.matches.map((m) => ({
          start: at(m.start),
          end: at(m.end),
          groups: m.groups.map((g) => (g ? [at(g[0]), at(g[1])] : null)),
        })),
      };
    }),
  };
}
