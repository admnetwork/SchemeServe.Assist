import { useCallback, useEffect, useState } from "react";

// The open and closed pages of the list of a build (BU1 of slice 19).
// - A page opens by itself only when the build does not run, when it needs the person, and when isHeld() is false: the person then works in
//   the list. A result during the run opens and closes nothing.
// - The choice of the person always wins. No page closes by itself, because it can hold typed words.
export function usePageFolds(needsPerson: readonly string[], isRunning: boolean, isHeld: () => boolean) {
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const keys = needsPerson.join("\n");
  useEffect(() => {
    if (isRunning || keys === "" || isHeld()) return;
    const all = keys.split("\n");
    setOpened((now) => (all.every((key) => now.has(key)) ? now : new Set([...now, ...all])));
    // isHeld reads the focus at that moment, so a new one is no reason to look again.
  }, [keys, isRunning]);
  const isOpen = (key: string) => chosen.get(key) ?? opened.has(key);
  const set = useCallback((key: string, open: boolean) => setChosen((now) => new Map(now).set(key, open)), []);
  return { isOpen, set };
}
