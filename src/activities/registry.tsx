import { useMemo } from "react";
import type { RegisteredRenderer, RendererProps, RendererSpec } from "./types";

/** `activity:<type>@<major>` (ADR-0002). */
export function featureId(type: string, version: number): string {
  return `activity:${type}@${String(version)}`;
}

/** Erases the data type, keeping parse and component together. */
export function defineRenderer<D>(spec: RendererSpec<D>): RegisteredRenderer {
  const { Component, parse } = spec;
  function Render({ data, ...rest }: RendererProps<unknown>) {
    const parsed = useMemo(() => parse(data), [data]);
    return parsed === null ? null : <Component {...rest} data={parsed} />;
  }
  Render.displayName = `Activity(${spec.type})`;
  return {
    type: spec.type,
    version: spec.version,
    selfReview: spec.selfReview ?? false,
    ownsSubmit: spec.ownsSubmit ?? false,
    accepts: (data) => parse(data) !== null,
    Render,
  };
}

/**
 * Explicit, deterministic renderer registry (ARCHITECTURE §6). Registering the same
 * type and version twice throws; unknown activities are never silently skipped.
 */
export class ActivityRegistry {
  private readonly renderers = new Map<string, RegisteredRenderer>();

  register(renderer: RegisteredRenderer): this {
    const key = featureId(renderer.type, renderer.version);
    if (this.renderers.has(key)) throw new Error(`renderer ${key} is registered twice`);
    this.renderers.set(key, renderer);
    return this;
  }

  resolve(type: string, version: number): RegisteredRenderer | undefined {
    return this.renderers.get(featureId(type, version));
  }

  features(): string[] {
    return [...this.renderers.keys()].sort();
  }
}
