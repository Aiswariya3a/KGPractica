import type { DisplaySettings } from "../ipc/bindings/DisplaySettings";

export const DISPLAY_KEY = ["display"] as const;

/** Applies the learner's display settings to the document (DESIGN.md §10). */
export function applyDisplay(
  settings: DisplaySettings,
  root: HTMLElement = document.documentElement,
): void {
  root.dataset.theme = settings.theme;
  root.style.fontSize = settings.text_scale === 100 ? "" : `${String(settings.text_scale)}%`;
  if (settings.motion === "reduce") root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  if (settings.contrast === "more") root.dataset.contrast = "more";
  else delete root.dataset.contrast;
}

/** Whether the page is showing the dark theme now (for drawings that pick their own colours). */
export function isDarkTheme(root: HTMLElement = document.documentElement): boolean {
  const theme = root.dataset.theme;
  if (theme === "dark") return true;
  if (theme !== "system") return false;
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

/** Whether motion should be reduced: the app setting, or the operating system's. */
export function prefersReducedMotion(): boolean {
  if (document.documentElement.dataset.motion === "reduce") return true;
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
