import { useId, useLayoutEffect, useRef, useState } from "react";
import { changes, deriveStructures } from "../dsa/derive";
import { DsaState } from "../dsa/DsaView";
import type { ExecutionTrace, HeapObject, Step, Value } from "../trace";
import { Stepper } from "../Stepper";
import { caption, changedNames, describeValue } from "./captions";
import { GuidedState } from "./GuidedState";

function Prim({ v }: { v: Extract<Value, { t: "p" }> }) {
  return <code>{describeValue(v, {})}</code>;
}

function objectLabel(o: HeapObject | undefined): string {
  switch (o?.kind) {
    case "list":
    case "tuple":
    case "set":
    case "dict":
      return o.kind;
    case "function":
      return `function ${o.name}`;
    case "class":
      return `class ${o.name}`;
    case "object":
    case "other":
      return o.type;
    default:
      return "object";
  }
}

interface ReferenceScope {
  prefix: string;
  heap: Step["heap"];
  selected: number | null;
  select: (id: number) => void;
}

function Ref({ id, scope }: { id: number; scope: ReferenceScope }) {
  const object = scope.heap[String(id)];
  const label = `${objectLabel(object)} #${String(id)}`;
  if (!object) return <span className="trace-ref trace-ref-missing">{label} (not shown)</span>;
  const target = `${scope.prefix}-heap-${String(id)}`;
  return (
    <a
      className={`trace-ref${scope.selected === id ? " trace-ref-selected" : ""}`}
      href={`#${target}`}
      onClick={(e) => {
        e.preventDefault();
        scope.select(id);
        const card = document.getElementById(target);
        // Object details remain available in structure mode and for function/class references.
        let disclosure = card?.closest("details");
        while (disclosure) {
          disclosure.open = true;
          disclosure = disclosure.parentElement?.closest("details") ?? null;
        }
        card?.focus();
      }}
    >
      {label} <span aria-hidden="true">↗</span>
    </a>
  );
}

function Val({ v, scope }: { v: Value; scope: ReferenceScope }) {
  return v.t === "p" ? <Prim v={v} /> : <Ref id={v.id} scope={scope} />;
}
function ObjectCard({
  id,
  o,
  changed,
  scope,
}: {
  id: string;
  o: HeapObject;
  changed: boolean;
  scope: ReferenceScope;
}) {
  const title = (() => {
    switch (o.kind) {
      case "list":
      case "tuple":
      case "set":
      case "dict":
        return o.kind;
      case "function":
        return `function ${o.name}(${o.params.join(", ")})`;
      case "class":
        return `class ${o.name}`;
      case "object":
        return `${o.type} object`;
      case "other":
        return o.type;
      case "pending":
        return "object";
    }
  })();
  return (
    <div
      className={`heap-object${changed ? " changed" : ""}${scope.selected === Number(id) ? " heap-selected" : ""}`}
      id={`${scope.prefix}-heap-${id}`}
      tabIndex={-1}
    >
      <p className="heap-title">
        <span className="heap-number">#{id}</span> {title}
        {changed && <span className="visually-hidden"> (changed in this step)</span>}
      </p>
      {(o.kind === "list" || o.kind === "tuple" || o.kind === "set") && (
        <ol className="heap-items" start={0}>
          {o.items.map((item, i) => (
            <li key={i}>
              <span className="muted">{o.kind === "set" ? "" : `${String(i)}: `}</span>
              <Val v={item} scope={scope} />
            </li>
          ))}
          {o.more > 0 && <li className="muted">and {o.more} more</li>}
        </ol>
      )}
      {o.kind === "dict" && (
        <ul className="heap-items">
          {o.entries.map(([k, v], i) => (
            <li key={i}>
              <Val v={k} scope={scope} />: <Val v={v} scope={scope} />
            </li>
          ))}
          {o.more > 0 && <li className="muted">and {o.more} more</li>}
        </ul>
      )}
      {o.kind === "object" && (
        <ul className="heap-items">
          {o.attrs.map(([name, v]) => (
            <li key={name}>
              {name}: <Val v={v} scope={scope} />
            </li>
          ))}
        </ul>
      )}
      {o.kind === "other" && <code>{o.repr}</code>}
    </div>
  );
}

function State({
  trace,
  index,
  asStructures,
}: {
  trace: ExecutionTrace;
  index: number;
  asStructures: boolean;
}) {
  const step = trace.steps[index] as Step;
  const before = trace.steps[index - 1];
  const prefix = useId();
  const [selected, select] = useState<number | null>(null);
  const scope: ReferenceScope = { prefix, heap: step.heap, selected, select };
  const changedObjects = new Set(
    Object.keys(step.heap).filter(
      (id) => JSON.stringify(step.heap[id]) !== JSON.stringify(before?.heap[id]),
    ),
  );
  return (
    <div className="trace-state">
      <section aria-label="Frames">
        <h4>
          Variables <span className="muted">· call frames</span>
        </h4>
        {step.stack.map((frame, depth) => {
          const changed = index > 0 ? changedNames(frame, step, before) : new Set<string>();
          const isGlobal = frame.name === "Global frame";
          const isCode = (v: Value) =>
            v.t === "r" && ["function", "class"].includes(step.heap[String(v.id)]?.kind ?? "");
          const shown = isGlobal ? frame.locals.filter(([, v]) => !isCode(v)) : frame.locals;
          const hidden = isGlobal ? frame.locals.filter(([, v]) => isCode(v)) : [];
          return (
            <div
              key={frame.id}
              className={`frame${depth === step.stack.length - 1 ? " frame-top" : ""}`}
            >
              <p className="frame-title">
                {frame.name === "Global frame" ? "Global variables" : frame.name}
                {depth === step.stack.length - 1 && <span className="frame-active">Current</span>}
              </p>
              {shown.length === 0 && hidden.length === 0 && (
                <p className="muted">No variables yet.</p>
              )}
              <table>
                <tbody>
                  {shown.map(([name, v]) => (
                    <tr key={name} className={changed.has(name) ? "changed" : undefined}>
                      <th scope="row">{name}</th>
                      <td>
                        <Val v={v} scope={scope} />
                        {changed.has(name) && <span className="visually-hidden"> (changed)</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hidden.length > 0 && (
                <details>
                  <summary>Functions and classes ({hidden.length})</summary>
                  <ul>
                    {hidden.map(([name, v]) => (
                      <li key={name}>
                        <code>{name}</code> <Val v={v} scope={scope} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          );
        })}
        {step.event === "return" && step.returned && step.stack.at(-1)?.name !== "Global frame" && (
          <p>
            Return value: <Val v={step.returned} scope={scope} />
          </p>
        )}
      </section>
      <section aria-label="Objects">
        <h4>{asStructures ? "Data structures" : "Objects"}</h4>
        {asStructures && <DerivedStructures step={step} before={index > 0 ? before : undefined} />}
        {asStructures ? (
          <details className="trace-object-details">
            <summary>Object details</summary>
            <Objects scope={scope} changed={changedObjects} index={index} />
          </details>
        ) : (
          <Objects scope={scope} changed={changedObjects} index={index} />
        )}
      </section>
      <section aria-label="Output so far">
        <h4>Output</h4>
        {step.stdout > 0 ? (
          <pre className="trace-output">{trace.stdout.slice(0, step.stdout)}</pre>
        ) : (
          <p className="trace-empty">Nothing printed yet.</p>
        )}
      </section>
    </div>
  );
}

function Objects({
  scope,
  changed,
  index,
}: {
  scope: ReferenceScope;
  changed: Set<string>;
  index: number;
}) {
  const entries = Object.entries(scope.heap);
  const code = entries.filter(([, o]) => o.kind === "function" || o.kind === "class");
  const data = entries.filter(([, o]) => o.kind !== "function" && o.kind !== "class");
  const cards = (items: typeof entries) =>
    items.map(([id, o]) => (
      <ObjectCard key={id} id={id} o={o} changed={index > 0 && changed.has(id)} scope={scope} />
    ));
  return (
    <>
      {!data.length && !code.length && <p className="trace-empty">No objects yet.</p>}
      <div className="heap-grid">{cards(data)}</div>
      {code.length > 0 && (
        <details className="trace-object-details">
          <summary>Functions and classes ({code.length})</summary>
          <div className="heap-grid">{cards(code)}</div>
        </details>
      )}
    </>
  );
}
/** Python Tutor-style view (ADR-0016): code with the current line, frames, objects, output. */
/** Lists, dicts and linked nodes drawn as data structures (viz:dsa@1 derived from the trace). */
function DerivedStructures({ step, before }: { step: Step; before: Step | undefined }) {
  const now = deriveStructures(step);
  if (now.structures.length === 0) {
    return <p className="muted">No lists, dicts or linked nodes in this step.</p>;
  }
  return (
    <DsaState
      structures={now.structures}
      state={now.state}
      highlight={before ? changes(now, deriveStructures(before)) : []}
    />
  );
}

function CodePane({ lines, step, ran }: { lines: string[]; step: Step; ran: number | null }) {
  const list = useRef<HTMLOListElement>(null);
  const next = step.event === "line" || step.event === "call" ? step.line : null;
  const completed = next === null ? step.line : ran;
  useLayoutEffect(() => {
    const root = list.current;
    const line = root?.children[(next ?? completed ?? 0) - 1];
    if (!root || !line) return;
    const box = root.getBoundingClientRect();
    const row = line.getBoundingClientRect();
    if (row.top < box.top) root.scrollTop -= box.top - row.top + 8;
    else if (row.bottom > box.bottom) root.scrollTop += row.bottom - box.bottom + 8;
  }, [next, completed]);
  return (
    <div className="trace-source">
      <div className="guide-section-heading">
        <h4>Code</h4>
        <span>
          {next !== null
            ? `Next: line ${next}`
            : step.event === "exception"
              ? `Error: line ${step.line}`
              : `Last line: ${step.line}`}
        </span>
      </div>
      <ol ref={list} className="trace-code" aria-label="Code">
        {lines.map((text, i) => {
          const n = i + 1;
          const current = next === n;
          const finished = completed === n && !current;
          const error = finished && step.event === "exception";
          return (
            <li
              key={n}
              className={
                current ? "current" : error ? "trace-line-error" : finished ? "ran" : undefined
              }
              aria-current={current ? "step" : undefined}
            >
              <span className="line-marker" aria-hidden="true">
                {current ? "›" : error ? "!" : finished ? "✓" : ""}
              </span>
              <span className="line-no">{n}</span>
              <code>{text || " "}</code>
              {current && <span className="visually-hidden"> (next to run)</span>}
              {finished && (
                <span className="visually-hidden">{error ? " (error)" : " (just ran)"}</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
export function PythonTraceView({ trace, code }: { trace: ExecutionTrace; code: string }) {
  const [mode, setMode] = useState<"guide" | "structures" | "memory">("guide");
  const lines = code.replace(/\n$/, "").split("\n");
  if (trace.steps.length === 0) {
    return (
      <div className="unsupported" role="note" aria-label="Visualization error">
        <strong>
          <span aria-hidden="true">⚠ </span>The code could not run
          {trace.error ? `: ${trace.error}` : "."}
          {trace.error_line ? ` (line ${String(trace.error_line)})` : ""}
        </strong>
      </div>
    );
  }
  return (
    <div className="trace-view">
      {trace.truncated.steps && (
        <p role="note" className="trace-note">
          Showing the first {trace.steps.length.toLocaleString("en")} steps. Try a smaller input to
          see the whole run.
        </p>
      )}
      {trace.truncated.objects && (
        <p role="note" className="trace-note">
          Some objects are not shown: there are more than 200. Try smaller data.
        </p>
      )}
      <Stepper
        label="Python execution"
        count={trace.steps.length}
        caption={(i) => caption(trace, i)}
        guided
      >
        {(index) => {
          const step = trace.steps[index] as Step;
          const previous = trace.steps[index - 1];
          const ran = previous?.event === "line" ? previous.line : null;
          return (
            <>
              {mode === "guide" && index === 0 && trace.steps.length > 1 && (
                <p className="guide-start-hint">
                  Select Next step to follow the code and see values change.
                </p>
              )}
              <div className="trace-mode" role="group" aria-label="Visualization view">
                <button
                  type="button"
                  aria-pressed={mode === "guide"}
                  onClick={() => setMode("guide")}
                >
                  Walkthrough
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "structures"}
                  onClick={() => setMode("structures")}
                >
                  Data structures
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "memory"}
                  onClick={() => setMode("memory")}
                >
                  Memory details
                </button>
              </div>
              <div className="trace-panes">
                <CodePane lines={lines} step={step} ran={ran} />
                {mode === "guide" ? (
                  <GuidedState trace={trace} index={index} />
                ) : (
                  <State trace={trace} index={index} asStructures={mode === "structures"} />
                )}
              </div>
            </>
          );
        }}
      </Stepper>
      {trace.error && (
        <p role="note" className="trace-note">
          The program stopped with an error: {trace.error}
          {trace.error_line ? ` (line ${String(trace.error_line)})` : ""}.
        </p>
      )}
    </div>
  );
}
