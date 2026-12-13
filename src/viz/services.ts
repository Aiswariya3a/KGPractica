import { createContext, useContext } from "react";
import type { RuntimeClient } from "../runtime/client";
import { runtime } from "../runtime/runtimes";

/** What visualizations need from the app; tests substitute fakes. */
export interface VizServices {
  python(): RuntimeClient;
}

export const VizServicesContext = createContext<VizServices>({ python: () => runtime("python") });

export function useVizServices(): VizServices {
  return useContext(VizServicesContext);
}
