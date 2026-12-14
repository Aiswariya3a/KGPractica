/** Colour pairs for generated covers; all keep white text readable (≥ 4.5:1). */
const PALETTES: readonly [string, string][] = [
  ["#1d4ed8", "#0f766e"],
  ["#6d28d9", "#1d4ed8"],
  ["#0f766e", "#166534"],
  ["#9f1239", "#6d28d9"],
  ["#b45309", "#9f1239"],
  ["#0e7490", "#1e40af"],
  ["#3730a3", "#0f766e"],
  ["#166534", "#0e7490"],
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
  const [from, to] = PALETTES[h % PALETTES.length] ?? ["#1d4ed8", "#0f766e"];
  const gradient = `cover-${String(h % 100000)}`;
  const rotate = (h >> 8) % 360;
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
      <g opacity="0.16" fill="none" stroke="#ffffff" strokeWidth="2">
        <circle cx="270" cy="30" r="70" transform={`rotate(${String(rotate)} 270 30)`} />
        <circle cx="270" cy="30" r="110" />
        <circle cx="40" cy="190" r="60" />
        <path d="M0 140 L320 60" />
      </g>
      <g opacity="0.22" fill="#ffffff">
        {[0, 1, 2, 3, 4].map((i) => (
          <circle key={i} cx={24 + i * 14} cy={24} r={2.5} />
        ))}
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
