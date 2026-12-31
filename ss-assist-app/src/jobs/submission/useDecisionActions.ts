import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { acceptAllPicks, acceptClef, acceptConvention, acceptDerived, acceptPick, undoPick, type Decision } from "../../domain/ingest/resolve";
import type { QuoteDraft } from "../../domain/quote/quote-answers";

// The actions of the person on the decisions of the review: accept a proposal, accept all of one kind, and the answers of an
// "answers" decision. Each one changes the draft in memory only.

type DecisionActions = {
  // The decisions of the last render.
  decisionsRef: MutableRefObject<readonly Decision[]>;
  // False after a choice: the check then waits the short time.
  typed: MutableRefObject<boolean>;
  setDraft: Dispatch<SetStateAction<QuoteDraft>>;
  setDeclined: Dispatch<SetStateAction<ReadonlySet<string>>>;
};

export function useDecisionActions({ decisionsRef, typed, setDraft, setDeclined }: DecisionActions) {
  // Accept Clef's preselected option of one open decision. Below the threshold nothing is selected, so there is
  // nothing to accept. acceptClef also refuses a decision that the person closed.
  const acceptClefOf = useCallback((key: string) => {
    const decision = decisionsRef.current.find((item) => item.key === key);
    if (decision === undefined || decision.closed !== null) return;
    // A value that code derived comes first, because Clef gives no proposal beside it (T9f). A convention comes only on a
    // decision with neither (Task 9u).
    const accept = decision.derived !== null ? acceptDerived : decision.clef?.preselected === true ? acceptClef : decision.convention !== null ? acceptConvention : null;
    if (accept === null) return;
    typed.current = false;
    setDraft((current) => {
      const result = accept(current, decision);
      return result.ok ? result.draft : current;
    });
  }, []);

  // "Accept the N choices Clef made": each open decision whose Clef option is preselected.
  const acceptAllClef = useCallback(() => {
    const open = decisionsRef.current.filter((item) => item.closed === null && item.clef?.preselected === true);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptClef(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  // Task 9aa: the answers of a fact with several answers. Accept puts an answer in the draft with the source "person".
  // "Not this" declines it. Undo takes back either. Nothing is stored.
  const changePick = useCallback((decisionKey: string, change: (draft: QuoteDraft, decision: Decision) => { ok: true; draft: QuoteDraft } | { ok: false }) => {
    const decision = decisionsRef.current.find((item) => item.key === decisionKey);
    if (decision === undefined) return;
    typed.current = false;
    setDraft((current) => {
      const result = change(current, decision);
      return result.ok ? result.draft : current;
    });
  }, []);
  const acceptPickOf = useCallback((decisionKey: string, key: string) => changePick(decisionKey, (current, decision) => acceptPick(current, decision, key)), [changePick]);
  const acceptAllPicksOf = useCallback((decisionKey: string) => changePick(decisionKey, acceptAllPicks), [changePick]);
  const declinePick = useCallback((key: string) => setDeclined((current) => new Set(current).add(key)), []);
  const undoPickOf = useCallback(
    (decisionKey: string, key: string) => {
      setDeclined((current) => {
        if (!current.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      changePick(decisionKey, (current, decision) => undoPick(current, decision, key));
    },
    [changePick],
  );

  // "Accept the N values that code worked out": each open decision with a derived value (T9f).
  const acceptAllDerived = useCallback(() => {
    // A model's reading of a tick box, or its suggestion from a list, is not a value that code worked out (Task 9v).
    const open = decisionsRef.current.filter((item) => item.closed === null && item.derived !== null && item.derived.by === undefined);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptDerived(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  // "Accept the N conventions": each open decision that a scheme convention prefills (Task 9u). Clef's button does not
  // accept them, so the person sees the two kinds apart.
  const acceptAllConventions = useCallback(() => {
    const open = decisionsRef.current.filter((item) => item.closed === null && item.convention !== null);
    typed.current = false;
    setDraft((current) => {
      let next = current;
      for (const decision of open) {
        const result = acceptConvention(next, decision);
        if (result.ok) next = result.draft;
      }
      return next;
    });
  }, []);

  return { acceptClefOf, acceptAllClef, acceptAllDerived, acceptAllConventions, acceptPickOf, acceptAllPicksOf, declinePick, undoPickOf };
}
