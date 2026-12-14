import type { ReactNode } from "react";
import { InfoIcon, LightbulbIcon, StarIcon, WarningIcon } from "../../ui/icons";

const TYPES = {
  info: { Icon: InfoIcon, label: "Info" },
  tip: { Icon: LightbulbIcon, label: "Tip" },
  important: { Icon: StarIcon, label: "Important" },
  warning: { Icon: WarningIcon, label: "Warning" },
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
  const key = type in TYPES ? (type as keyof typeof TYPES) : "info";
  const { Icon, label } = TYPES[key];
  const heading = title ? `${label}: ${title}` : label;
  return (
    <aside className={`callout callout-${key}`} aria-label={heading}>
      <span className="callout-icon">
        <Icon />
      </span>
      <div className="callout-body">
        <p className="callout-title">{title ?? label}</p>
        {children}
      </div>
    </aside>
  );
}
