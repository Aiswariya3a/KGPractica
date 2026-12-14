import { useState } from "react";
import { InlineMarkdown } from "../../markdown/InlineMarkdown";
import { common, items } from "../guards";
import type { Common, Item } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";
import { feedbackFor, LETTERS, Mark } from "./shared";

function tileClass(selected: boolean, correct: boolean | undefined): string {
  let c = "choice choice-tile";
  if (selected) c += " is-selected";
  if (correct === true) c += " is-correct";
  if (correct === false) c += " is-wrong";
  return c;
}

interface ChoiceData extends Common {
  options: Item[];
}

function parse(data: unknown): ChoiceData | null {
  const c = common(data);
  const options = c && items(c.raw, "options");
  return c && options ? { ...c, options } : null;
}

function SingleChoice({ data, idPrefix, disabled, feedback, onChange }: RendererProps<ChoiceData>) {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <fieldset className="choices" disabled={disabled}>
      <legend className="visually-hidden">Choose one answer</legend>
      {data.options.map((o, i) => (
        <div key={o.id} className={tileClass(selected === o.id, feedbackFor(feedback, o.id))}>
          <input
            type="radio"
            id={`${idPrefix}-${o.id}`}
            name={`${idPrefix}-choice`}
            checked={selected === o.id}
            onChange={() => {
              setSelected(o.id);
              onChange({ kind: "choice", selected: o.id });
            }}
          />
          <span className="choice-letter" aria-hidden="true">
            {LETTERS[i]}
          </span>
          <label htmlFor={`${idPrefix}-${o.id}`}>
            <InlineMarkdown>{o.text}</InlineMarkdown>
          </label>
          <Mark correct={feedbackFor(feedback, o.id)} />
        </div>
      ))}
    </fieldset>
  );
}

function MultiChoice({ data, idPrefix, disabled, feedback, onChange }: RendererProps<ChoiceData>) {
  const [selected, setSelected] = useState<string[]>([]);
  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
    // Keep the authored option order so responses are stable.
    const ordered = data.options.map((o) => o.id).filter((o) => next.includes(o));
    setSelected(ordered);
    onChange(ordered.length > 0 ? { kind: "multi_choice", selected: ordered } : null);
  }
  return (
    <fieldset className="choices" disabled={disabled}>
      <legend className="visually-hidden">Choose every answer that applies</legend>
      <p className="muted">Select all that apply.</p>
      {data.options.map((o, i) => (
        <div key={o.id} className={tileClass(selected.includes(o.id), feedbackFor(feedback, o.id))}>
          <input
            type="checkbox"
            id={`${idPrefix}-${o.id}`}
            checked={selected.includes(o.id)}
            onChange={() => toggle(o.id)}
          />
          <span className="choice-letter" aria-hidden="true">
            {LETTERS[i]}
          </span>
          <label htmlFor={`${idPrefix}-${o.id}`}>
            <InlineMarkdown>{o.text}</InlineMarkdown>
          </label>
          <Mark correct={feedbackFor(feedback, o.id)} />
        </div>
      ))}
    </fieldset>
  );
}

export const multipleChoice = defineRenderer({
  type: "multiple-choice",
  version: 1,
  parse,
  Component: SingleChoice,
});
export const multiSelect = defineRenderer({
  type: "multi-select",
  version: 1,
  parse,
  Component: MultiChoice,
});
