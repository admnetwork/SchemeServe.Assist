// Keeps the place of the person when parts of a long page open above it (slice 19 Task 16). The place is the element with the focus when it is
// in view, or else the element at the top of the view, below the sticky status.

const NOTHING = () => {};

function scrollerOf(element: HTMLElement): Element {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.scrollingElement ?? document.documentElement;
}

function placeIn(within: HTMLElement, sticky: HTMLElement | null): Element | null {
  const focused = document.activeElement;
  if (focused !== null && within.contains(focused) && sticky?.contains(focused) !== true) {
    const { top, bottom } = focused.getBoundingClientRect();
    if (bottom > 0 && top < window.innerHeight) return focused;
  }
  // jsdom has no elementFromPoint.
  const { left, width } = within.getBoundingClientRect();
  const at = document.elementFromPoint?.(left + width / 2, (sticky ?? within).getBoundingClientRect().bottom + 8) ?? null;
  return at !== null && at !== within && within.contains(at) ? at : null;
}

// Gives the function that puts the place back after the change.
export function holdPlace(within: HTMLElement | null, sticky: HTMLElement | null): () => void {
  const place = within === null ? null : placeIn(within, sticky);
  if (within === null || place === null) return NOTHING;
  const before = place.getBoundingClientRect().top;
  const scroller = scrollerOf(within) as HTMLElement;
  // The browser can also correct the scroll, and the two would add up.
  scroller.style.setProperty("overflow-anchor", "none");
  return () => {
    const moved = place.getBoundingClientRect().top - before;
    if (moved !== 0) scroller.scrollTop += moved;
    requestAnimationFrame(() => scroller.style.removeProperty("overflow-anchor"));
  };
}
