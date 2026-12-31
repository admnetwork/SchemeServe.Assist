import { useEffect, type MutableRefObject } from "react";
import type { RuleTestResult } from "../../domain/rule-test/run";
import { testReply } from "./test-text";
import type { RulesData } from "./useRules";
import type { CaseView } from "./useRuleTest";

// The run that a request in words asks for: the open of the scheme and the case.
export type RequestedRun = { openId: string; caseId: number };

type RequestedRunOptions = {
  pending: MutableRefObject<RequestedRun | null>;
  view: CaseView;
  run: (data: RulesData) => RuleTestResult | null;
  say: (speaker: "assist", text: string) => void;
  data: RulesData | undefined;
  // True while the rules view shows.
  shown: boolean;
};

// The run of a test request starts once its case is loaded. A read that fails or is refused ends the wait, and the
// Test tab shows why.
export function useRequestedRun({ pending, view, run, say, data, shown }: RequestedRunOptions): void {
  useEffect(() => {
    const requested = pending.current;
    if (!requested) return;
    // The run belongs to the rules view of that open. When the person leaves the view, the run is dropped.
    if (!shown || !data || data.scheme.openId !== requested.openId) {
      pending.current = null;
      return;
    }
    if (view.kind === "none" || view.kind === "reading") return;
    pending.current = null;
    if (view.kind !== "loaded" || view.caseId !== requested.caseId || view.result !== null) return;
    const result = run(data);
    if (result) say("assist", testReply(result));
  }, [pending, view, run, say, data, shown]);
}
