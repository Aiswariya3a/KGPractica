import type { ReactNode } from "react";
import type { IconName } from "./types";

/**
 * Built-in component icons for viz:scene@1 (ADR-0029), drawn on a 24×24 grid with the current
 * colour. Courses pick an icon by name; they never supply drawings, so nothing course-supplied
 * becomes markup.
 */
const PATHS: Record<IconName, ReactNode> = {
  person: (
    <>
      <circle cx="12" cy="7.5" r="3.5" />
      <path d="M4.5 20.5c0-4.1 3.4-7 7.5-7s7.5 2.9 7.5 7" />
    </>
  ),
  laptop: (
    <>
      <rect x="4" y="5" width="16" height="11" rx="1.5" />
      <path d="M2 19.5h20M9.5 19.5l.6-1.5h3.8l.6 1.5" />
    </>
  ),
  phone: (
    <>
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.2" />
      <path d="M10.5 18.5h3" />
    </>
  ),
  browser: (
    <>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="M2.5 8.5h19M5.5 6.3h.01M7.8 6.3h.01M10.1 6.3h.01" />
    </>
  ),
  server: (
    <>
      <rect x="3.5" y="3.5" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="17" height="7" rx="1.5" />
      <path d="M7 7h.01M7 17h.01M11 7h6M11 17h6" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
      <path d="M4.5 5.5v13c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8v-13" />
      <path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8" />
    </>
  ),
  cache: (
    <>
      <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8Z" />
    </>
  ),
  cloud: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18.5Z" />
    </>
  ),
  "load-balancer": (
    <>
      <circle cx="12" cy="5" r="2.5" />
      <circle cx="5" cy="19" r="2.5" />
      <circle cx="12" cy="19" r="2.5" />
      <circle cx="19" cy="19" r="2.5" />
      <path d="M12 7.5v9M10.6 7 6.2 16.8M13.4 7l4.4 9.8" />
    </>
  ),
  queue: (
    <>
      <rect x="2.5" y="8" width="5" height="8" rx="1" />
      <rect x="9.5" y="8" width="5" height="8" rx="1" />
      <rect x="16.5" y="8" width="5" height="8" rx="1" />
      <path d="M4 4.5h15l-2-2M20 19.5H5l2 2" />
    </>
  ),
  repository: (
    <>
      <path d="M5 4.5A2 2 0 0 1 7 2.5h12v15H7a2 2 0 0 0-2 2Z" />
      <path d="M5 19.5a2 2 0 0 0 2 2h12v-4M9 6.5h6" />
    </>
  ),
  branch: (
    <>
      <circle cx="6.5" cy="5" r="2.2" />
      <circle cx="6.5" cy="19" r="2.2" />
      <circle cx="17.5" cy="8" r="2.2" />
      <path d="M6.5 7.2v9.6M17.5 10.2c0 4-11 2.6-11 6.6" />
    </>
  ),
  commit: (
    <>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M2 12h6.5M15.5 12H22" />
    </>
  ),
  folder: (
    <>
      <path d="M2.5 6.5a2 2 0 0 1 2-2h4.5l2 2.5h8.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z" />
    </>
  ),
  file: (
    <>
      <path d="M6 2.5h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1Z" />
      <path d="M14 2.5v5h5M8.5 13h7M8.5 16.5h7" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.5v2.5" />
    </>
  ),
  key: (
    <>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.7 12.3 9.8-9.8M16.5 6.5l3 3M14 9l2 2" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M2.5 12h19M12 2.5c2.6 2.6 3.8 5.8 3.8 9.5s-1.2 6.9-3.8 9.5c-2.6-2.6-3.8-5.8-3.8-9.5S9.4 5.1 12 2.5Z" />
    </>
  ),
  cpu: (
    <>
      <rect x="5.5" y="5.5" width="13" height="13" rx="1.5" />
      <rect x="9" y="9" width="6" height="6" rx=".5" />
      <path d="M9.5 2v3.5M14.5 2v3.5M9.5 18.5V22M14.5 18.5V22M2 9.5h3.5M2 14.5h3.5M18.5 9.5H22M18.5 14.5H22" />
    </>
  ),
  memory: (
    <>
      <rect x="2.5" y="6.5" width="19" height="9" rx="1" />
      <path d="M6 9.5v3M10 9.5v3M14 9.5v3M18 9.5v3M5 15.5v3M9 15.5v3M15 15.5v3M19 15.5v3" />
    </>
  ),
  terminal: (
    <>
      <rect x="2.5" y="4" width="19" height="16" rx="2" />
      <path d="m6.5 9 3 3-3 3M11.5 15.5h5" />
    </>
  ),
  package: (
    <>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z" />
      <path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" />
    </>
  ),
};

/** Each icon's family, which colours its badge: people and devices, code, data, security, network. */
export type IconCategory = "client" | "compute" | "data" | "security" | "network";

const CATEGORY: Record<IconName, IconCategory> = {
  person: "client",
  laptop: "client",
  phone: "client",
  browser: "client",
  server: "compute",
  terminal: "compute",
  cpu: "compute",
  "load-balancer": "compute",
  package: "compute",
  cloud: "compute",
  database: "data",
  cache: "data",
  memory: "data",
  queue: "data",
  file: "data",
  folder: "data",
  repository: "data",
  commit: "data",
  branch: "data",
  lock: "security",
  key: "security",
  globe: "network",
};

export const ICON_CATEGORIES: readonly IconCategory[] = [
  "client",
  "compute",
  "data",
  "security",
  "network",
];

export function iconCategory(name: IconName): IconCategory {
  return CATEGORY[name];
}

/** An icon centred on (0, 0), `size` pixels across. */
export function SceneIcon({ name, size }: { name: IconName; size: number }) {
  const s = size / 24;
  return (
    <g
      className="scene-icon"
      transform={`translate(${String(-size / 2)} ${String(-size / 2)}) scale(${String(s)})`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </g>
  );
}
