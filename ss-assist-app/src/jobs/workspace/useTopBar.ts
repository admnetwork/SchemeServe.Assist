import { useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionProposal } from "../scheme/session-proposal";
import type { LeaveDoor } from "./useLeaveDoor";

// What the page gives to the top bar: the proposals of this session, and the action of "Start".

export type SessionHistoryItem = { id: string; number: number; title: string };

export type SessionHistory = {
  items: readonly SessionHistoryItem[];
  current?: string;
  // Absent while a specification build makes its calls, because a pick closes the build.
  select?: (id: string) => void;
};

// useMemo keeps the same list while the proposals are the same, so the report below runs only on a change.
export function useSessionItems(proposals: readonly SessionProposal[]): SessionHistoryItem[] {
  return useMemo(() => proposals.map(({ number, proposal }) => ({ id: proposal.id, number, title: proposal.title })), [proposals]);
}

type HistoryOptions = {
  items: SessionHistoryItem[];
  shownId: string | undefined;
  buildHeld: boolean;
  // Shows a proposal, and moves the focus to its heading.
  select: (id: string) => void;
  door: LeaveDoor;
  onHistory: ((history: SessionHistory) => void) | undefined;
};

export function useHistoryReport({ items, shownId, buildHeld, select, door, onHistory }: HistoryOptions): void {
  // The top bar gets a function that stays the same, so a render of the workspace does not render the top bar again.
  const pick = useRef((id: string) => select(id));
  pick.current = (id) => (id === shownId ? select(id) : door.ask.current({ to: "proposal", id }));
  const pickFromHistory = useCallback((id: string) => pick.current(id), []);
  useEffect(() => {
    onHistory?.({ items, current: shownId, ...(buildHeld ? {} : { select: pickFromHistory }) });
  }, [items, shownId, pickFromHistory, buildHeld, onHistory]);
}

// off says why "Start" is off. onStart is undefined on the first page.
export function useHomeReport(onHome: ((home: { go: () => void; off?: string }) => void) | undefined, onStart: (() => void) | undefined, off: string | undefined): void {
  const goHome = useRef(onStart);
  goHome.current = onStart;
  useEffect(() => {
    onHome?.({ go: () => goHome.current?.(), ...(off === undefined ? {} : { off }) });
  }, [off, onHome]);
}
