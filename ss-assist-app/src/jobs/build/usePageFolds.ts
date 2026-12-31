import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// The open and closed pages of the list of a build (BU1 of slice 19).
// - A page opens by itself only when the build does not run and the page needs the person. A result during the run opens and closes nothing.
// - The choice of the person always wins. No page closes by itself, because it can hold typed words.
// - hold() notes the place of the person before pages open, and gives a function that puts it back after them. The focus does not move.
export function usePageFolds(needsPerson: readonly string[], isRunning: boolean, hold: () => () => void) {
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const putBack = useRef<(() => void) | null>(null);
  const keys = needsPerson.join("\n");
  useEffect(() => {
    const all = keys.split("\n");
    if (isRunning || keys === "" || all.every((key) => opened.has(key))) return;
    putBack.current = hold();
    setOpened(new Set([...opened, ...all]));
    // hold reads the page at that moment, so a new one is no reason to look again.
  }, [keys, isRunning]);
  useLayoutEffect(() => {
    putBack.current?.();
    putBack.current = null;
  }, [opened]);
  const isOpen = (key: string) => chosen.get(key) ?? opened.has(key);
  const set = useCallback((key: string, open: boolean) => setChosen((now) => new Map(now).set(key, open)), []);
  return { isOpen, set };
}
