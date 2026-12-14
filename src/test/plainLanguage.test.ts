// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * DESIGN §11.12: student screens use plain words. This reads every screen, activity, lesson and
 * visualization source file, collects the text a learner can see (JSX text and sentence-like
 * strings), and fails on technical words. The technical side lives behind "Details", in the
 * files listed in ALLOWED.
 */
const BANNED: [RegExp, string][] = [
  [/\bwebassembly\b|\bwasm\b/i, "say what it does, e.g. 'runs inside KGPractica'"],
  [/\bpyodide\b|\bsql\.js\b|\bsqlite\b|\bclang\b/i, "name the language: Python, SQL, C"],
  [/\bruntimes?\b/i, "name the language, or 'code'"],
  [/\brepositor(y|ies)\b/i, "'course', 'course address', or 'your copy on GitHub'"],
  [/\bforks?\b|\bforked\b/i, "'your copy on GitHub' or 'your submission space'"],
  [/\bcommits?\b/i, "'sent at 3:40 pm'"],
  [/\bsha\b|\bchecksums?\b|\bhash-chained\b/i, "leave out, or move to Details"],
  [/\bsnapshots?\b/i, "'your work' or 'your progress'"],
  [/\btamper-(evident|proof)\b/i, "move to Details"],
  [/\bintegrity record\b/i, "'a note about your work'"],
  [/\bcredential store\b/i, "'secure password store'"],
];

/** Where technical words are expected: the Details sections. */
const ALLOWED = new Set(["screens/submissions/SubmissionDetails.tsx"]);

const ROOTS = ["screens", "activities", "markdown", "viz", "ui", "app", "App.tsx"];
const SRC = join(__dirname, "..");

/** Attributes that never reach the screen. */
const HIDDEN_ATTRS = new Set(["className", "id", "key", "htmlFor", "href", "name", "type", "to"]);

function files(path: string): string[] {
  const full = join(SRC, path);
  if (statSync(full).isFile()) return [path];
  return readdirSync(full).flatMap((entry) => files(join(path, entry)));
}

function visibleText(file: string): { text: string; line: number }[] {
  const source = readFileSync(join(SRC, file), "utf8");
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: { text: string; line: number }[] = [];
  const add = (node: ts.Node, text: string) =>
    found.push({ text, line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1 });

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxAttribute(node) && HIDDEN_ATTRS.has(node.name.getText(sf))) return;
    if (ts.isJsxText(node)) {
      if (node.getText(sf).trim()) add(node, node.getText(sf));
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // Sentences and labels, not identifiers or keys.
      if (/\s/.test(node.text) && /[a-z]/i.test(node.text)) add(node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      add(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" … "));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

describe("plain language on student screens (DESIGN §11.12)", () => {
  const sources = ROOTS.flatMap(files)
    .map((f) => f.split(sep).join("/"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !ALLOWED.has(f));

  it("finds the screens to check", () => {
    expect(sources.length).toBeGreaterThan(50);
  });

  it("uses no technical words in text a learner can see", () => {
    const problems: string[] = [];
    for (const file of sources) {
      for (const { text, line } of visibleText(file)) {
        for (const [pattern, instead] of BANNED) {
          const m = pattern.exec(text);
          if (m) problems.push(`${file}:${line} "${m[0]}" → ${instead}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
