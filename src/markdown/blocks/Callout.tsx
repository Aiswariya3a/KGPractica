import type { ReactNode } from "react";

const TYPES = {
  info: { icon: "i", label: "Info" },
  tip: { icon: "★", label: "Tip" },
  important: { icon: "!", label: "Important" },
  warning: { icon: "⚠", label: "Warning" },
} as const;

export function Callout({
  type,
  title,
  children,
}: {
  type: string;
  title?: string;
  children: ReactNode;
}) {
  const kind = type in TYPES ? TYPES[type as keyof typeof TYPES] : TYPES.info;
  const heading = title ? `${kind.label}: ${title}` : kind.label;
  return (
    <aside className={`callout callout-${type in TYPES ? type : "info"}`} aria-label={heading}>
      <p className="callout-title">
        <span aria-hidden="true">{kind.icon} </span>
        {heading}
      </p>
      {children}
    </aside>
  );
}
