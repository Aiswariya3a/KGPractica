import type { CoderServices } from "../activities/coder/services";

/** No runtime packs: downloads aren't set up (tests that don't touch C). */
export const NO_PACKS: CoderServices["packs"] = {
  list: () => Promise.resolve({ configured: false, installed: [] }),
  check: () => Promise.reject(new Error("no runtime packs in this test")),
  install: () => Promise.reject(new Error("no runtime packs in this test")),
};
