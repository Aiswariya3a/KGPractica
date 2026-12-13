import { useId, useState } from "react";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { common, isObj, optStr, rubric, str } from "../guards";
import type { Common, RubricItem } from "../guards";
import { defineRenderer } from "../registry";
import type { RendererProps } from "../types";

interface FreeTextData extends Common {
  guidance?: string;
  code: boolean;
  maxLength: number;
  rubric: RubricItem[];
}

function base(data: unknown) {
  const c = common(data);
  const r = c && rubric(c.raw);
  const maxLength = typeof c?.raw.max_length === "number" ? c.raw.max_length : 20_000;
  return c && r ? { c, r, maxLength } : null;
}

function parseShort(data: unknown): FreeTextData | null {
  const b = base(data);
  const guidance = b && optStr(b.c.raw, "response_guidance");
  return b
    ? {
        ...b.c,
        rubric: b.r,
        maxLength: b.maxLength,
        code: false,
        ...(guidance ? { guidance } : {}),
      }
    : null;
}

function parseTask(data: unknown): FreeTextData | null {
  const b = base(data);
  if (!b) return null;
  const instructions = str(b.c.raw, "instructions");
  const deliverable = b.c.raw.deliverable;
  if (instructions === null || !isObj(deliverable)) return null;
  const description = optStr(deliverable, "description");
  const guidance = description ? `${instructions}\n\n${description}` : instructions;
  return {
    ...b.c,
    rubric: b.r,
    maxLength: b.maxLength,
    code: deliverable.kind === "code",
    guidance,
  };
}

function FreeText({ data, disabled, onChange }: RendererProps<FreeTextData>) {
  const [text, setText] = useState("");
  const id = useId();
  return (
    <div className="field">
      {data.guidance && (
        <div className="guidance">
          <LessonMarkdown markdown={data.guidance} />
        </div>
      )}
      <label htmlFor={id}>{data.code ? "Your code" : "Your answer"}</label>
      <textarea
        id={id}
        className={data.code ? "mono" : undefined}
        rows={data.code ? 12 : 6}
        maxLength={data.maxLength}
        value={text}
        disabled={disabled}
        spellCheck={!data.code}
        aria-describedby={`${id}-count`}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.trim() ? { kind: "free_text", text: e.target.value } : null);
        }}
      />
      <p id={`${id}-count`} className="muted">
        {text.length} of {data.maxLength} characters
      </p>
    </div>
  );
}

export const shortAnswer = defineRenderer({
  type: "short-answer",
  version: 1,
  parse: parseShort,
  Component: FreeText,
  selfReview: true,
});
export const practicalTask = defineRenderer({
  type: "practical-task",
  version: 1,
  parse: parseTask,
  Component: FreeText,
  selfReview: true,
});

/** The rubric of a review activity, for the self-review step. */
export function rubricOf(data: unknown): RubricItem[] {
  return (isObj(data) && rubric(data)) || [];
}
