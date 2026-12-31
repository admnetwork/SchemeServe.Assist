import { useEffect, useRef, useState } from "react";
import { PUBLISHED, SAVED, versionKey, type PickedVersions, type VersionChoice, type VersionListState } from "./useCompareVersions";

type VersionPickOptions = {
  list: VersionListState;
  // The versions of a compare of the chat.
  picked?: PickedVersions | undefined;
  // True while the compare reads.
  busy: boolean;
};

// The two versions that the person picks for the compare. problem says why Compare is off, if it is for the pick.
export function useVersionPick({ list, picked, busy }: VersionPickOptions) {
  const choices: VersionChoice[] = [SAVED, PUBLISHED];
  if (list.status === "read") for (const version of list.published) choices.push({ kind: "history", version });
  const [fromKey, setFromKey] = useState(picked?.from ?? versionKey(PUBLISHED));
  const [toKey, setToKey] = useState(picked?.to ?? versionKey(SAVED));
  const find = (key: string) => choices.find((choice) => versionKey(choice) === key);
  const from = find(fromKey);
  const to = find(toKey);

  const lastPicked = useRef(picked?.n);
  // A compare of the chat sets the controls.
  useEffect(() => {
    if (!picked || lastPicked.current === picked.n) return;
    lastPicked.current = picked.n;
    setFromKey(picked.from);
    setToKey(picked.to);
  }, [picked]);

  // Why Compare is off, if it is. While the list is read again, an older version is not in it yet, so no reason shows.
  let problem: "gone" | "same" | undefined;
  if (list.status !== "reading" && (!from || !to)) problem = "gone";
  else if (fromKey === toKey) problem = "same";
  const off = busy || !from || !to || fromKey === toKey;

  return { choices, fromKey, setFromKey, toKey, setToKey, from, to, problem, off };
}
