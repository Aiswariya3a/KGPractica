/** Layout for viz:scene@1: node centres, curved connections, and points along them. */

export interface Point {
  x: number;
  y: number;
}

export const WIDTH = 1000;
export const HEIGHT = 520;
/** Half the size of a component card. */
export const HALF_W = 62;
export const HALF_H = 44;
const PAD_X = 96;
const PAD_Y = 80;
/** Space kept between a connection's end and the card, for the arrowhead. */
const GAP = 8;

/** Authors place components on a 0–100 grid; this keeps cards inside the drawing. */
export function centre(x: number, y: number): Point {
  return {
    x: PAD_X + (x / 100) * (WIDTH - 2 * PAD_X),
    y: PAD_Y + (y / 100) * (HEIGHT - 2 * PAD_Y),
  };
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

export function pathOf({ start, control, end }: Curve): string {
  const f = (n: number) => n.toFixed(1);
  return `M ${f(start.x)} ${f(start.y)} Q ${f(control.x)} ${f(control.y)} ${f(end.x)} ${f(end.y)}`;
}

/** Smooth start and stop, so a message visibly leaves and arrives. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
