import { createContext, useContext } from "react";
import { getDataset } from "../ipc/commands";
import type { RuntimeClient } from "../runtime/client";
import { runtime } from "../runtime/runtimes";

/** What visualizations need from the app; tests substitute fakes. */
export interface VizServices {
  python(): RuntimeClient;
  sql(): RuntimeClient;
  /** The JavaScript-flavor regex worker. */
  regex(): RuntimeClient;
  /** A module's dataset script, for viz:sql-steps@1. */
  dataset(contentId: string, moduleId: string, name: string): Promise<string>;
}

export const VizServicesContext = createContext<VizServices>({
  python: () => runtime("python"),
  sql: () => runtime("sql"),
  regex: () => runtime("regex"),
  dataset: getDataset,
});

export function useVizServices(): VizServices {
  return useContext(VizServicesContext);
}
