/** Layout for viz:scene@1: node centres, curved connections, points along them, and framing. */

export interface Point {
  x: number;
  y: number;
}

/** The 0–100 authoring grid spans this many drawing units. */
const SPAN_X = 820;
const SPAN_Y = 380;
/** Half the size of a component card. */
export const HALF_W = 86;
export const HALF_H = 58;
/** Space kept between a connection's end and the card, for the arrowhead. */
const GAP = 10;

/** Authors place components on a 0–100 grid. */
export function centre(x: number, y: number): Point {
  return { x: (x / 100) * SPAN_X, y: (y / 100) * SPAN_Y };
}

/** Where a ray from a card's centre towards `toward` leaves the card. */
function exitPoint(c: Point, toward: Point): Point {
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return c;
  const scale = Math.min(
    Math.abs(dx) < 1e-6 ? Infinity : (HALF_W + GAP) / Math.abs(dx),
    Math.abs(dy) < 1e-6 ? Infinity : (HALF_H + GAP) / Math.abs(dy),
  );
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

export interface Curve {
  start: Point;
  control: Point;
  end: Point;
}

/** A quadratic curve from card edge to card edge. Positive `bend` curves to the left of a→b. */
export function curve(a: Point, b: Point, bend: number): Curve {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  // Left of the direction of travel, with y pointing down.
  const control = {
    x: (a.x + b.x) / 2 + (dy / length) * (bend / 100) * length,
    y: (a.y + b.y) / 2 + (-dx / length) * (bend / 100) * length,
  };
  return { start: exitPoint(a, control), control, end: exitPoint(b, control) };
}

export function pointAt({ start, control, end }: Curve, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
    y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
  };
}

export function pathOf({ start, control, end }: Curve, reverse = false): string {
  const f = (n: number) => n.toFixed(1);
  const [a, b] = reverse ? [end, start] : [start, end];
  return `M ${f(a.x)} ${f(a.y)} Q ${f(control.x)} ${f(control.y)} ${f(b.x)} ${f(b.y)}`;
}

/** Smooth start and stop, so a message visibly leaves and arrives. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest box holding every rectangle, plus a margin: the drawing is framed to it. */
export function fit(boxes: Box[], margin: number): Box {
  if (boxes.length === 0) return { x: 0, y: 0, width: 100, height: 100 };
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return {
    x: left - margin,
    y: top - margin,
    width: right - left + 2 * margin,
    height: bottom - top + 2 * margin,
  };
}

/** Estimated width of a line of text, for sizing pills and chips before layout. */
export function textWidth(text: string, fontSize: number, mono = false): number {
  return [...text].length * fontSize * (mono ? 0.62 : 0.56);
}

/** A component's name on one line, or two balanced lines when it is long. */
export function wrapLabel(label: string, maxWidth: number, fontSize: number): string[] {
  if (textWidth(label, fontSize) <= maxWidth) return [label];
  const words = label.split(" ");
  if (words.length < 2) return [label];
  let best: string[] = [label];
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = [a, b];
    }
  }
  return best;
}
