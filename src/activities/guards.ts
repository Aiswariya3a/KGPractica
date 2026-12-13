/**
 * Narrowing helpers for activity data. Rust validated it against the schemas already; these
 * guards keep renderers honest at the IPC boundary (AGENTS.md: `unknown` until validated).
 */

export type Obj = Record<string, unknown>;

export function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(o: Obj, key: string): string | null {
  const v = o[key];
  return typeof v === "string" ? v : null;
}

export function optStr(o: Obj, key: string): string | undefined {
  const v = o[key];
  return typeof v === "string" ? v : undefined;
}

export interface Item {
  id: string;
  text: string;
}

/** An array of `{id, text}` objects (`textKey` names the text field). */
export function items(o: Obj, key: string, textKey = "text"): Item[] | null {
  const v = o[key];
  if (!Array.isArray(v)) return null;
  const out: Item[] = [];
  for (const entry of v) {
    if (!isObj(entry)) return null;
    const id = str(entry, "id");
    const text = str(entry, textKey);
    if (id === null || text === null) return null;
    out.push({ id, text });
  }
  return out;
}

export function strings(o: Obj, key: string): string[] {
  const v = o[key];
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
}

export interface Common {
  id: string;
  prompt: string;
  title?: string;
  hints: string[];
}

export function common(data: unknown): (Common & { raw: Obj }) | null {
  if (!isObj(data)) return null;
  const id = str(data, "id");
  const prompt = str(data, "prompt");
  if (id === null || prompt === null) return null;
  const title = optStr(data, "title");
  return { id, prompt, hints: strings(data, "hints"), raw: data, ...(title ? { title } : {}) };
}

export interface RubricItem {
  id: string;
  criterion: string;
  points: number;
}

export function rubric(o: Obj): RubricItem[] | null {
  const v = o.rubric;
  if (!Array.isArray(v)) return null;
  const out: RubricItem[] = [];
  for (const entry of v) {
    if (!isObj(entry)) return null;
    const id = str(entry, "id");
    const criterion = str(entry, "criterion");
    if (id === null || criterion === null) return null;
    out.push({ id, criterion, points: typeof entry.points === "number" ? entry.points : 1 });
  }
  return out;
}
