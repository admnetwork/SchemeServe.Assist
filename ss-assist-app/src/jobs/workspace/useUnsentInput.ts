import { useMemo, useRef } from "react";
import type { ReportUnsent } from "../useUnsent";

// The input that only a panel holds. Each panel reports its own, and no report renders the page.

export type Unsent = { has: boolean; count?: number };
type PanelInput = "submission" | "exports" | "endorsements" | "endorsementLoad" | "synthetic" | "specification" | "tables" | "personal";
export type UnsentInput = Record<PanelInput, Unsent>;

const NOTHING_UNSENT: Unsent = { has: false };

export function useUnsentInput() {
  const unsent = useRef<UnsentInput>({ submission: NOTHING_UNSENT, exports: NOTHING_UNSENT, endorsements: NOTHING_UNSENT, endorsementLoad: NOTHING_UNSENT, synthetic: NOTHING_UNSENT, specification: NOTHING_UNSENT, tables: NOTHING_UNSENT, personal: NOTHING_UNSENT });
  // Each function stays the same, so a panel does not report again at each render.
  const reportUnsent = useMemo(() => {
    const report =
      (name: PanelInput): ReportUnsent =>
      (has, count) => {
        unsent.current[name] = { has, count };
      };
    return { submission: report("submission"), exports: report("exports"), endorsements: report("endorsements"), endorsementLoad: report("endorsementLoad"), synthetic: report("synthetic"), specification: report("specification"), tables: report("tables"), personal: report("personal") };
  }, []);
  return { unsent, reportUnsent };
}
