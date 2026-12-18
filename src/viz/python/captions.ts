import type { ExecutionTrace, Frame, HeapObject, Step, Value } from "../trace";

/** Python-style text for a primitive. */
function prim(v: Extract<Value, { t: "p" }>): string {
  if (v.k === "str") return `'${String(v.v)}'`;
  if (v.k === "bool") return v.v ? "True" : "False";
  if (v.k === "NoneType") return "None";
  return String(v.v);
}

function plural(n: number, word: string): string {
  return `${String(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** Short text for a value: primitives as Python writes them, objects by what they are. */
export function describeValue(v: Value | undefined, heap: Record<string, HeapObject>): string {
  if (!v) return "nothing";
  if (v.t === "p") return prim(v);
  const o = heap[String(v.id)];
  if (!o || o.kind === "pending") return `object #${String(v.id)}`;
  switch (o.kind) {
    case "list":
    case "tuple":
    case "set": {
      const n = o.items.length + o.more;
      const small = o.more === 0 && o.items.length <= 6 && o.items.every((i) => i.t === "p");
      if (small) {
        const [open, close] =
          o.kind === "list" ? ["[", "]"] : o.kind === "tuple" ? ["(", ")"] : ["{", "}"];
        return `${open}${o.items.map((i) => (i.t === "p" ? prim(i) : "…")).join(", ")}${close}`;
      }
      return `a ${o.kind} of ${plural(n, "item")}`;
    }
    case "dict":
      return `a dict with ${plural(o.entries.length + o.more, "key")}`;
    case "function":
      return `function ${o.name}`;
    case "class":
      return `class ${o.name}`;
    case "object":
      return `a ${o.type} object`;
    case "other":
      return o.repr;
  }
}

function sameValue(
  a: Value,
  b: Value,
  heapA: Record<string, HeapObject>,
  heapB: Record<string, HeapObject>,
): boolean {
  if (a.t !== b.t) return false;
  if (a.t === "p" && b.t === "p") return a.k === b.k && a.v === b.v;
  if (a.t === "r" && b.t === "r") {
    return (
      a.id === b.id && JSON.stringify(heapA[String(a.id)]) === JSON.stringify(heapB[String(b.id)])
    );
  }
  return false;
}

/** Variables of `frame` that are new or changed since the same frame in `before`. */
export function changedNames(frame: Frame, step: Step, before: Step | undefined): Set<string> {
  const changed = new Set<string>();
  const old = before?.stack.find((f) => f.id === frame.id);
  for (const [name, value] of frame.locals) {
    const was = old?.locals.find(([n]) => n === name)?.[1];
    if (!was || !sameValue(was, value, before?.heap ?? {}, step.heap)) changed.add(name);
  }
  return changed;
}

function args(frame: Frame | undefined, heap: Record<string, HeapObject>): string {
  return (frame?.locals ?? []).map(([n, v]) => `${n} = ${describeValue(v, heap)}`).join(", ");
}

/**
 * One plain-language line per step (DESIGN §11): what the previous line did, or the call,
 * return or error at this step.
 */
export function caption(trace: ExecutionTrace, index: number): string {
  const step = trace.steps[index];
  if (!step) return "";
  const before = trace.steps[index - 1];
  const top = step.stack.at(-1);
  const name = top?.name ?? "";
  const printed = before ? trace.stdout.slice(before.stdout, step.stdout).replace(/\n$/, "") : "";
  const printedText = printed
    ? ` It printed "${printed.length > 60 ? `${printed.slice(0, 60)}…` : printed}".`
    : "";

  if (step.event === "exception")
    return `Error on line ${String(step.line)}: ${step.exception ?? "an exception"}.`;
  if (step.event === "call") {
    return name === "Global frame"
      ? "The program starts."
      : `Calling ${name}(${args(top, step.heap)}).${printedText}`;
  }
  if (step.event === "return") {
    if (name === "Global frame") return `The program ends.${printedText}`;
    return `${name} returns ${describeValue(step.returned, step.heap)}.${printedText}`;
  }
  if (!before || !top) return `The program starts at line ${String(step.line)}.`;
  if (before.event === "call")
    return `${name === "Global frame" ? "The program" : name} starts at line ${String(step.line)}.`;

  const changes = [...changedNames(top, step, before)].map((n) => {
    const value = top.locals.find(([v]) => v === n)?.[1];
    const existed =
      before.stack.find((f) => f.id === top.id)?.locals.some(([v]) => v === n) ?? false;
    return existed
      ? `\`${n}\` becomes ${describeValue(value, step.heap)}`
      : `\`${n}\` is set to ${describeValue(value, step.heap)}`;
  });
  const shown = changes.slice(0, 3);
  const more = changes.length > 3 ? ` and ${plural(changes.length - 3, "more change")}` : "";
  const what = shown.length > 0 ? `: ${shown.join("; ")}${more}.` : ".";
  if (before.event === "return" && before.stack.at(-1)?.id !== top.id) {
    return `Back in ${name === "Global frame" ? "the main program" : name}${what}${printedText}`;
  }
  return `Line ${String(before.line)} ran${what}${printedText}`;
}
