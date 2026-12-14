export type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const ICONS: Record<Tone, string> = {
  success: "✓",
  warning: "!",
  danger: "✕",
  info: "●",
  neutral: "○",
};

/** Status with an icon and text, never color alone (DESIGN §2). */
export function StatusBadge({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span className={`badge tone-${tone}`}>
      <span aria-hidden="true">{ICONS[tone]}</span>
      {children}
    </span>
  );
}
