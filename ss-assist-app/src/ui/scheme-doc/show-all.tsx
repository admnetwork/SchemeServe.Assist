import { useEffect, useRef, useState } from "react";

// A list that shows its first items, and all of them after a press (slice 13). The button goes away, so the focus goes to the first new item.

export type FirstNew = { ref?: (element: HTMLElement | null) => void; tabIndex?: number };

export function useShowAll(atOnce: number) {
  const [isAll, setIsAll] = useState(false);
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (isAll) first.current?.focus();
  }, [isAll]);
  // The attributes of the item at this place.
  const newAt = (index: number): FirstNew => (isAll && index === atOnce ? { ref: (element) => void (first.current = element), tabIndex: -1 } : {});
  return { isAll, showAll: () => setIsAll(true), newAt };
}

export const showAllText = (count: number): string => `Show all ${count}`;
// open names the reason of the page that waits for an item that does not show yet.
export const ShowAll = ({ count, onPress, open }: { count: number; onPress: () => void; open?: string }) => (
  <button type="button" className="spec__link" data-open={open} onClick={onPress}>
    {showAllText(count)}
  </button>
);
