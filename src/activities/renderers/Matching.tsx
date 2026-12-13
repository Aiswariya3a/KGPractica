import { useState } from "react";
import { InlineMarkdown } from "../../markdown/InlineMarkdown";
import { common, items } from "../guards";
import type { Common, Item } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { feedbackFor, LETTERS, Mark } from "./shared";

interface MatchingData extends Common {
  left: Item[];
  right: Item[];
}

function parse(data: unknown): MatchingData | null {
  const c = common(data);
  const left = c && items(c.raw, "left");
  const right = c && items(c.raw, "right");
  return c && left && right && right.length <= LETTERS.length ? { ...c, left, right } : null;
}

/** Each left item gets a native select of lettered right items: keyboard-only by design. */
function Matching({ data, idPrefix, disabled, feedback, onChange }: RendererProps<MatchingData>) {
  const [pairs, setPairs] = useState<Record<string, string>>({});
  function choose(left: string, right: string) {
    const next = Object.fromEntries(
      Object.entries({ ...pairs, [left]: right }).filter(([, value]) => value !== ""),
    );
    setPairs(next);
    const complete = data.left.every((l) => next[l.id]);
    onChange(
      complete
        ? { kind: "pairs", pairs: data.left.map((l) => ({ left: l.id, right: next[l.id] ?? "" })) }
        : null,
    );
  }
  return (
    <div className="matching">
      <section aria-label="Answers to match">
        <ol className="lettered" type="A">
          {data.right.map((r, i) => (
            <li key={r.id}>
              <span className="letter" aria-hidden="true">
                {LETTERS[i]}
              </span>
              <span className="visually-hidden">{LETTERS[i]}: </span>
              <InlineMarkdown>{r.text}</InlineMarkdown>
            </li>
          ))}
        </ol>
      </section>
      <ul className="match-rows">
        {data.left.map((l) => (
          <li key={l.id}>
            <label htmlFor={`${idPrefix}-${l.id}`}>
              <InlineMarkdown>{l.text}</InlineMarkdown>
            </label>
            <select
              id={`${idPrefix}-${l.id}`}
              value={pairs[l.id] ?? ""}
              disabled={disabled}
              onChange={(e) => choose(l.id, e.target.value)}
            >
              <option value="">Choose…</option>
              {data.right.map((r, i) => (
                <option key={r.id} value={r.id}>
                  {LETTERS[i]}
                </option>
              ))}
            </select>
            <Mark correct={feedbackFor(feedback, l.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export const matching = defineRenderer({
  type: "matching",
  version: 1,
  parse,
  Component: Matching,
});
