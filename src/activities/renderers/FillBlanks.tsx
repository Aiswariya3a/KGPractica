import { useState } from "react";
import { common, isObj, str } from "../guards";
import type { Common } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { feedbackFor, Mark } from "./shared";

type Part = { text: string } | { blank: string };

interface BlanksData extends Common {
  parts: Part[];
  blanks: string[];
}

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_-]+)\s*\}\}/g;

export function splitTemplate(template: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    const index = match.index;
    if (index > last) parts.push({ text: template.slice(last, index) });
    parts.push({ blank: match[1] ?? "" });
    last = index + match[0].length;
  }
  if (last < template.length) parts.push({ text: template.slice(last) });
  return parts;
}

function parse(data: unknown): BlanksData | null {
  const c = common(data);
  const template = c && str(c.raw, "template");
  const raw = c?.raw.blanks;
  if (!c || template === null || template === undefined || !Array.isArray(raw)) return null;
  const blanks = raw.map((b) => (isObj(b) ? str(b, "id") : null));
  if (blanks.some((b) => b === null)) return null;
  const parts = splitTemplate(template);
  return { ...c, parts, blanks: blanks as string[] };
}

/** The template is shown as plain text with inputs in place of `{{blank}}` placeholders. */
function FillBlanks({ data, idPrefix, disabled, feedback, onChange }: RendererProps<BlanksData>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const total = data.blanks.length;
  function update(id: string, value: string) {
    const next = { ...answers, [id]: value };
    setAnswers(next);
    const complete = data.blanks.every((b) => (next[b] ?? "").trim() !== "");
    onChange(complete ? { kind: "blanks", answers: next } : null);
  }
  return (
    <div className="blanks-template">
      {data.parts.map((part, i) => {
        if ("text" in part) return <span key={i}>{part.text}</span>;
        const n = data.blanks.indexOf(part.blank) + 1;
        return (
          <span key={i} className="blank">
            <input
              type="text"
              id={`${idPrefix}-${part.blank}`}
              aria-label={`Blank ${String(n)} of ${String(total)}`}
              value={answers[part.blank] ?? ""}
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              size={Math.max(4, (answers[part.blank] ?? "").length + 1)}
              onChange={(e) => update(part.blank, e.target.value)}
            />
            <Mark correct={feedbackFor(feedback, part.blank)} />
          </span>
        );
      })}
    </div>
  );
}

export const fillBlanks = defineRenderer({
  type: "fill-blanks",
  version: 1,
  parse,
  Component: FillBlanks,
});
