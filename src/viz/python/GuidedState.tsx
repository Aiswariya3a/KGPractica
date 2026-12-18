import type { Frame, Step, Value, ExecutionTrace } from "../trace";
import { changedNames, describeValue } from "./captions";

const MAX_PREVIEW = 8;

/** Describe recorded values, not source-code guesses. Bounded for cyclic or large objects. */
export function valuePreview(
  value: Value,
  heap: Step["heap"],
  depth = 0,
  seen = new Set<number>(),
): string {
  if (value.t === "p") return describeValue(value, heap);
  const object = heap[String(value.id)];
  if (!object || object.kind === "pending") return "Value not captured";
  if (object.kind === "function") return `${object.name} (function)`;
  if (object.kind === "class") return `${object.name} (class)`;
  if (object.kind === "other") return object.repr;
  if (seen.has(value.id)) return "Same object";
  if (depth >= 2) return object.kind === "object" ? object.type : object.kind;
  const path = new Set(seen).add(value.id);
  const item = (v: Value) => valuePreview(v, heap, depth + 1, path);
  const suffix = (more: number) => (more > 0 ? ` … (${more} more)` : "");
  if (object.kind === "dict") {
    const shown = object.entries.slice(0, MAX_PREVIEW);
    return `{${shown.map(([k, v]) => `${item(k)}: ${item(v)}`).join(", ")}}${suffix(object.entries.length - shown.length + object.more)}`;
  }
  if (object.kind === "object") {
    const shown = object.attrs.slice(0, MAX_PREVIEW);
    return `${object.type} {${shown.map(([name, v]) => `${name}: ${item(v)}`).join(", ")}}${suffix(object.attrs.length - shown.length)}`;
  }
  const shown = object.items.slice(0, MAX_PREVIEW);
  const [open, close] =
    object.kind === "list" ? ["[", "]"] : object.kind === "tuple" ? ["(", ")"] : ["{", "}"];
  if (object.kind === "set" && object.items.length === 0 && object.more === 0) return "set()";
  return `${open}${shown.map(item).join(", ")}${object.kind === "tuple" && shown.length === 1 && object.more === 0 ? "," : ""}${close}${suffix(object.items.length - shown.length + object.more)}`;
}

function ValueDiagram({ value, heap }: { value: Value; heap: Step["heap"] }) {
  const object = value.t === "r" ? heap[String(value.id)] : undefined;
  if (object?.kind === "list" || object?.kind === "tuple" || object?.kind === "set") {
    const shown = object.items.slice(0, MAX_PREVIEW);
    const more = object.items.length - shown.length + object.more;
    return (
      <div className="guide-value-diagram">
        <span className="guide-value-kind">
          {object.kind} · {object.items.length + object.more}{" "}
          {object.items.length + object.more === 1 ? "item" : "items"}
        </span>
        {shown.length > 0 ? (
          <ol className="guide-cells" aria-label={`${object.kind} items`}>
            {shown.map((item, i) => (
              <li key={i}>
                {object.kind !== "set" && <small>Index {i}</small>}
                <code>{valuePreview(item, heap)}</code>
              </li>
            ))}
          </ol>
        ) : (
          <p className="guide-empty-value">Empty {object.kind}</p>
        )}
        {more > 0 && <small className="muted">{more} more items</small>}
      </div>
    );
  }
  if (object?.kind === "dict" || object?.kind === "object") {
    const entries =
      object.kind === "dict"
        ? object.entries.map(([k, v]) => [valuePreview(k, heap), v] as const)
        : object.attrs;
    const shown = entries.slice(0, MAX_PREVIEW);
    const more = entries.length - shown.length + (object.kind === "dict" ? object.more : 0);
    return (
      <div className="guide-value-diagram">
        <span className="guide-value-kind">
          {object.kind === "dict" ? "Dictionary" : object.type}
        </span>
        {shown.length > 0 ? (
          <div
            className="guide-pairs"
            role="group"
            aria-label={object.kind === "dict" ? "Dictionary keys and values" : "Object properties"}
          >
            {object.kind === "dict" && (
              <div className="guide-pair-heading">
                <span>Key</span>
                <span>Value</span>
              </div>
            )}
            {shown.map(([key, v], i) => (
              <div className="guide-pair" key={i}>
                <code>{key}</code>
                <code>{valuePreview(v, heap)}</code>
              </div>
            ))}
          </div>
        ) : (
          <p className="guide-empty-value">
            No {object.kind === "dict" ? "entries" : "captured properties"} yet
          </p>
        )}
        {more > 0 && <small className="muted">{more} more</small>}
      </div>
    );
  }
  return <code className="guide-scalar">{valuePreview(value, heap)}</code>;
}

function VariableCards({
  frame,
  step,
  previous,
}: {
  frame: Frame;
  step: Step;
  previous: Step | undefined;
}) {
  const changed = changedNames(frame, step, previous);
  const before = previous?.stack.find((old) => old.id === frame.id);
  const oldValues = new Map(before?.locals ?? []);
  // Put changed values first. Stable order for all other names.
  const variables = [...frame.locals].sort(
    ([a], [b]) => Number(changed.has(b)) - Number(changed.has(a)),
  );
  const removed = (before?.locals ?? []).filter(
    ([name]) => !frame.locals.some(([n]) => n === name),
  );
  const card = ([name, value]: [string, Value]) => {
    const old = oldValues.get(name);
    const isChanged = !!previous && changed.has(name);
    const alias =
      value.t === "r"
        ? frame.locals.find(([n, v]) => n !== name && v.t === "r" && v.id === value.id)?.[0]
        : undefined;
    return (
      <article
        key={name}
        className={`guide-variable${isChanged ? " guide-variable-changed" : ""}`}
        aria-label={`Variable ${name}`}
      >
        <div className="guide-variable-head">
          <strong>{name}</strong>
          {isChanged && <span className="guide-change-label">{old ? "Updated" : "New"}</span>}
        </div>
        {isChanged && old && previous && (
          <div className="guide-before">
            <span>Before</span>
            <code>{valuePreview(old, previous.heap)}</code>
          </div>
        )}
        <ValueDiagram value={value} heap={step.heap} />
        {alias && (
          <p className="guide-alias">
            Shares the same object as <code>{alias}</code>.
          </p>
        )}
      </article>
    );
  };
  return (
    <>
      {variables.length === 0 && (
        <p className="guide-empty-value">No variables have been created here yet.</p>
      )}
      <div className="guide-variable-grid">{variables.slice(0, MAX_PREVIEW).map(card)}</div>
      {variables.length > MAX_PREVIEW && (
        <details className="guide-more">
          <summary>{variables.length - MAX_PREVIEW} more variables</summary>
          <div className="guide-variable-grid">{variables.slice(MAX_PREVIEW).map(card)}</div>
        </details>
      )}
      {removed.length > 0 && (
        <p className="guide-removed">
          No longer defined here: {removed.map(([name]) => name).join(", ")}.
        </p>
      )}
    </>
  );
}

/** The default view: current values and output, with scope and before/after only where useful. */
export function GuidedState({ trace, index }: { trace: ExecutionTrace; index: number }) {
  const step = trace.steps[index];
  if (!step) return null;
  const previous = trace.steps[index - 1];
  const active = step.stack.at(-1);
  const complete = index === trace.steps.length - 1 && !trace.truncated.steps;
  const isFunction = active && active.name !== "Global frame";
  const returned = step.event === "return" && isFunction ? step.returned : undefined;
  const output = trace.stdout.slice(0, step.stdout);
  return (
    <div className="guided-state">
      {returned && (
        <section className="guide-return" aria-label="Function result">
          <h4>Function result</h4>
          <p>
            <code>{active?.name}</code> returns
          </p>
          <ValueDiagram value={returned} heap={step.heap} />
        </section>
      )}
      <section aria-label="Current variables">
        <div className="guide-section-heading">
          <h4>Variables now</h4>
          {isFunction && <span>Inside {active.name}</span>}
        </div>
        {active ? (
          <VariableCards frame={active} step={step} previous={previous} />
        ) : (
          <p className="guide-empty-value">No variables shown in this step.</p>
        )}
        {step.stack
          .slice(0, -1)
          .reverse()
          .map((frame) => (
            <details key={frame.id} className="guide-more">
              <summary>
                {frame.name === "Global frame"
                  ? "Variables outside this function"
                  : `Variables in ${frame.name}`}
              </summary>
              <VariableCards frame={frame} step={step} previous={previous} />
            </details>
          ))}
      </section>
      <section className="guide-output-section" aria-label="Output so far">
        <div className="guide-section-heading">
          <h4>{complete ? "Program output" : "Output so far"}</h4>
          {step.stdout > (previous?.stdout ?? 0) && (
            <span className="guide-output-new">New output</span>
          )}
        </div>
        {output.length ? (
          <pre className="guide-output">{output}</pre>
        ) : (
          <p className="guide-empty-value">Nothing printed yet.</p>
        )}
      </section>
    </div>
  );
}
