/** The band inside a scroller's top and bottom edge where a drag scrolls it. */
const EDGE_ZONE = 56;
/** Pixels a second with the pointer on the very edge. */
const MAX_SPEED = 900;

/**
 * How fast a drag scrolls its list, in pixels a second (negative is up), for
 * a pointer at `y` over a scroller whose visible rows span `top` to `bottom`.
 *
 * Nothing outside the list, so aiming at a row above or below it holds the
 * list still; inside, the speed grows with the square of the depth into the
 * band, so the first pixels creep and only the edge itself runs. A speed and
 * not a step: the caller multiplies by the frame's length, so a 120Hz screen
 * scrolls no faster than a 60Hz one.
 */
export function edgeScrollSpeed(y: number, top: number, bottom: number): number {
  if (y < top || y > bottom) return 0;
  const zone = Math.min(EDGE_ZONE, (bottom - top) / 3);
  if (zone <= 0) return 0;
  const up = (top + zone - y) / zone;
  if (up > 0) return -MAX_SPEED * up * up;
  const down = (y - (bottom - zone)) / zone;
  if (down > 0) return MAX_SPEED * down * down;
  return 0;
}
