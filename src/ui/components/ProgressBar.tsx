/** A progress bar whose value is always also written as text (never colour alone). */
export function ProgressBar({
  percent,
  label,
  text,
  size = "md",
}: {
  /** 0–100; rounded down for display. */
  percent: number;
  /** What is measured, for screen readers ("Course progress"). */
  label: string;
  /** Visible text; defaults to "N% complete". */
  text?: string;
  size?: "sm" | "md";
}) {
  const value = Math.max(0, Math.min(100, Math.floor(percent)));
  return (
    <div className={`progress progress-${size}`}>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <div className="progress-fill" style={{ width: `${String(value)}%` }} />
      </div>
      <span className="progress-text">{text ?? `${String(value)}% complete`}</span>
    </div>
  );
}
