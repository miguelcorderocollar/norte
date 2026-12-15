/** Distance (px) a horizontal drag must pass to change image. */
export const SWIPE_DISTANCE = 60

/**
 * Where a horizontal drag of `dx` px ends up. Stops at the ends (like iOS Photos): no wrap-around, so the first and last image are always obvious.
 * Dragging left (negative dx) goes to the next image.
 */
export function swipeTarget(index: number, count: number, dx: number): number {
  if (Math.abs(dx) < SWIPE_DISTANCE) return index
  const next = index + (dx < 0 ? 1 : -1)
  return next < 0 || next >= count ? index : next
}

/** How far the picture follows the finger: 1:1 where there is a neighbour, a stretchy third of it at an end. */
export function swipeOffset(index: number, count: number, dx: number): number {
  const atEnd = (dx > 0 && index === 0) || (dx < 0 && index >= count - 1)
  return atEnd ? dx / 3 : dx
}
