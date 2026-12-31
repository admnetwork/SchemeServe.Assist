import { useCallback, useMemo, useState } from "react";
import type { ReadEndorsementFile } from "../../domain/build/endorsements/file";
import { reviewLoad, type LoadTarget, type RowEdit } from "../../domain/build/endorsements/load";
import { endorsementConfirmOffReason } from "../off";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import type { EndorsementLoadRunView } from "./endorsement-load";

// The review of a loaded endorsement file (slice 11 Task 3): the edits of the person, and what Confirm would create.

type Options = { read: ReadEndorsementFile; target: LoadTarget; run?: Pick<EndorsementLoadRunView, "state">; onUnsent?: ReportUnsent };

export function useEndorsementReview({ read, target, run, onUnsent }: Options) {
  // The edits stay in React state only. A new file drops them, because a view gives each load its own key.
  const [edits, setEdits] = useState<ReadonlyMap<string, RowEdit>>(new Map());
  const review = useMemo(() => reviewLoad(read, target, edits), [read, target, edits]);
  const editOf = (unitId: string): RowEdit => edits.get(unitId) ?? {};
  const onEdit = (unitId: string) => (edit: RowEdit) =>
    setEdits((current) => {
      const next = new Map(current);
      if (Object.keys(edit).length === 0) next.delete(unitId);
      else next.set(unitId, edit);
      return next;
    });
  // A run fixes the review: the edits no longer change what Confirm sent.
  const locked = run !== undefined && run.state.status !== "idle" && run.state.status !== "refused";
  const [typed, setTyped] = useState<ReadonlySet<string>>(new Set());
  const onTyped = useCallback(
    (unitId: string, has: boolean) =>
      setTyped((current) => {
        if (current.has(unitId) === has) return current;
        const next = new Set(current);
        if (has) next.add(unitId);
        else next.delete(unitId);
        return next;
      }),
    [],
  );
  // A row that the person put back has no edit.
  const changed = new Set([...edits.keys(), ...typed]).size;
  useUnsent(changed > 0 && !locked, onUnsent, changed);
  // confirmOff says why Confirm waits for an open form of a row.
  return { review, editOf, onEdit, onTyped, locked, confirmOff: endorsementConfirmOffReason({ typed: typed.size > 0 }) };
}
