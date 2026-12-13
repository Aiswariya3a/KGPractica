import { SqlQueryWorkspace } from "../coder/SqlQueryWorkspace";
import type { SqlQueryData } from "../coder/SqlQueryWorkspace";
import { common, optStr, str } from "../guards";
import { defineRenderer } from "../registry";

function parse(data: unknown): SqlQueryData | null {
  const c = common(data);
  const dataset = c && str(c.raw, "dataset");
  if (!c || !dataset) return null;
  return {
    id: c.id,
    dataset,
    starterCode: optStr(c.raw, "starter_code") ?? "",
    orderMatters: c.raw.order_matters === true,
  };
}

export const sqlQuery = defineRenderer({
  type: "sql-query",
  version: 1,
  parse,
  Component: SqlQueryWorkspace,
  ownsSubmit: true,
});
