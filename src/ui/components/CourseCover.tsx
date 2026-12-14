/**
 * Navy-family pairs, the one rich colour block on a white page (DESIGN §2). White initials keep
 * at least 5:1 on every stop (large text needs 3:1); they work in light and dark themes.
 */
const PALETTES: readonly [string, string][] = [
  ["#2e276c", "#5b57c9"],
  ["#241f5a", "#4a4bb8"],
  ["#2e276c", "#3f5fc4"],
  ["#2a2463", "#5a4fbf"],
  ["#262b6e", "#4d63c9"],
  ["#30296f", "#6157c4"],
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
  const [from, to] = PALETTES[h % PALETTES.length] ?? ["#2e276c", "#5b57c9"];
  const gradient = `cover-${String(h % 100000)}`;
  return (
    <svg
      className={["course-cover", className].filter(Boolean).join(" ")}
      viewBox="0 0 320 180"
      preserveAspectRatio="xMinYMid slice"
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
      <g opacity="0.14" fill="none" stroke="#ffffff" strokeWidth="2">
        <circle cx="290" cy="20" r="90" />
        <circle cx="290" cy="20" r="130" />
      </g>
      <text
        x="24"
        y="150"
        fill="#ffffff"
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
