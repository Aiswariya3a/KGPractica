import type { VizServices } from "../viz/services";

const missing = (what: string) => () => {
  throw new Error(`${what} is not available in this test`);
};

/** Visualization services for tests: anything not given throws when used. */
export function vizServices(given: Partial<VizServices>): VizServices {
  return {
    python: missing("Python"),
    sql: missing("SQL"),
    regex: missing("regex"),
    dataset: () => Promise.reject(new Error("no datasets in this test")),
    ...given,
  };
}
