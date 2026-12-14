/**
 * Soft pairs in the KiTE navy family, light enough for navy initials (≥ 7:1). Covers stay calm:
 * a gentle wash, not artwork.
 */
const PALETTES: readonly [string, string][] = [
  ["#f3f2fd", "#e4e9fb"],
  ["#eef3fd", "#e6e2f9"],
  ["#f5f1fb", "#e3ebfb"],
  ["#eef1fb", "#ece6fa"],
  ["#f2f5fd", "#e5e3f8"],
  ["#f7f3fb", "#e8ecfb"],
];

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619);
  return h >>> 0;
}

const SMALL_WORDS = new Set(["a", "an", "and", "the", "of", "for", "to", "in", "on", "with"]);

/** Up to two capital letters from the title ("SQL for Beginners" → "SB"). */
export function initials(title: string): string {
  const words = title
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w) && !SMALL_WORDS.has(w.toLowerCase()));
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

/**
 * A course cover drawn from the course id: same course, same cover, no image download.
 * Decorative: the course title is always shown as text next to it.
 */
export function CourseCover({
  id,
  title,
  className,
}: {
  id: string;
  title: string;
  className?: string;
}) {
  const h = hash(id);
  const [from, to] = PALETTES[h % PALETTES.length] ?? ["#f3f2fd", "#e4e9fb"];
  const gradient = `cover-${String(h % 100000)}`;
  return (
    <svg
      className={["course-cover", className].filter(Boolean).join(" ")}
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill={`url(#${gradient})`} />
      <text
        x="24"
        y="150"
        fill="#2e276c"
        fontSize="56"
        fontWeight="700"
        fontFamily="Segoe UI, system-ui, sans-serif"
        letterSpacing="-1"
      >
        {initials(title) || "K"}
      </text>
    </svg>
  );
}
