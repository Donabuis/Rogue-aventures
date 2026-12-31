/** First entry of a strip of `size` out of `count` so that `selected` is on it, moving as little as possible from `first`. */
export function barWindow(count: number, selected: number, first: number, size: number): number {
  const last = Math.max(0, count - size);
  let at = Math.min(first, last);
  if (selected >= 0) {
    if (selected < at) at = selected;
    else if (selected >= at + size) at = selected - size + 1;
  }
  return Math.max(0, at);
}
