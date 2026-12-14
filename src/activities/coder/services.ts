import { createContext, useContext } from "react";
import type { RuntimeClient } from "../../runtime/client";
import type { RuntimeKind } from "../../runtime/protocol";
import type { Harness } from "../../runtime/tdd";
import type { AvailablePack } from "../../ipc/bindings/AvailablePack";
import type { InstalledPack } from "../../ipc/bindings/InstalledPack";
import type { PackProgress } from "../../ipc/bindings/PackProgress";
import type { RuntimePacks } from "../../ipc/bindings/RuntimePacks";

/** What the coder needs from the app; the practice screen provides it, tests provide fakes. */
export interface CoderServices {
  runtime(kind: RuntimeKind): RuntimeClient;
  runtimeLabel(kind: RuntimeKind): string;
  loadDataset(name: string): Promise<string>;
  saveDraft(activityId: string, code: string): Promise<void>;
  /** Guided-project files (ADR-0022), saved by path. Absent where projects can't be edited. */
  saveProjectFile?: (path: string, code: string) => Promise<void>;
  /** TDD only: the reference solution, mutants and hidden tests (fetched when checking). */
  loadTddHarness(activityId: string): Promise<Harness>;
  /** Runtime packs (C): installed list offline; checking and installing use the network. */
  packs: {
    list(): Promise<RuntimePacks>;
    check(name: string, version: string): Promise<AvailablePack>;
    install(
      name: string,
      version: string,
      onProgress: (p: PackProgress) => void,
    ): Promise<InstalledPack>;
  };
}

export const CoderServicesContext = createContext<CoderServices | null>(null);

export function useCoderServices(): CoderServices {
  const services = useContext(CoderServicesContext);
  if (!services) throw new Error("CoderServicesContext is missing");
  return services;
}
