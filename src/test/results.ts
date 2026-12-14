import type { Milestones } from "../ipc/bindings/Milestones";

/** An attempt that completed nothing and earned no badge. */
export const NO_MILESTONES: Milestones = { module_completed_xp: null, achievements: [] };
