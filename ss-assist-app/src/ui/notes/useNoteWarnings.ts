import { useMemo } from "react";
import type { Issue, Proposal } from "../../domain/proposal";
import type { SchemeWork } from "../../jobs/workspace/useSchemeWork";
import { oldNoteWarnings } from "./note-text";
import type { Notes } from "./useNotes";

// The warnings about an old note of a new question of the proposal in view (slice 13 Task 28).
export function useNoteWarnings(notes: Notes, proposal: Proposal | undefined, schemeId: number | null, newQuestions: SchemeWork["edit"]["newQuestions"]): readonly Issue[] {
  const loadedNotes = notes.load.kind === "ready" && notes.scheme?.items.schemeId === schemeId ? notes.load.notes : undefined;
  return useMemo(() => {
    const added = proposal && loadedNotes && newQuestions(proposal.id);
    return added ? oldNoteWarnings(loadedNotes, added.names, added.set) : [];
  }, [proposal, loadedNotes, newQuestions]);
}

export const withIssues = (proposal: Proposal, issues: readonly Issue[]): Proposal =>
  issues.length === 0 ? proposal : { ...proposal, action: { ...proposal.action, issues: [...proposal.action.issues, ...issues] } };
