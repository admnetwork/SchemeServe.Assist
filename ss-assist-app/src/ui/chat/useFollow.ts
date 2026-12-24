import { useEffect, type RefObject } from "react";

// Keep the end of the conversation in view while a reply comes in (slice 13 Task 10). When the person scrolls up to read,
// the place stays. count is the count of the messages: a new message always shows.

const NEAR_PX = 40;

export function useFollow(list: RefObject<HTMLElement>, count: number, on: boolean): void {
  useEffect(() => {
    const box = list.current?.closest(".panel__body, .dock__messages");
    if (!on || !box || !list.current || typeof ResizeObserver === "undefined") return;
    let follows = true;
    const toEnd = () => {
      if (follows) box.scrollTop = box.scrollHeight;
    };
    const onScroll = () => {
      follows = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_PX;
    };
    const observer = new ResizeObserver(toEnd);
    observer.observe(list.current);
    // The message box grows with its text, and then the conversation gets less room.
    observer.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    toEnd();
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, [list, count, on]);
}
