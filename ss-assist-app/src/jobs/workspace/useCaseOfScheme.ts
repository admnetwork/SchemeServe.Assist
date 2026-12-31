import { useEffect, useRef } from "react";
import type { CaseWork } from "./useCaseWork";

// A case belongs to its scheme. When the person opens another scheme, the case closes.
export function useCaseOfScheme(schemeId: number | undefined, cases: CaseWork["cases"]): void {
  const caseSchemeId = cases.openCase?.record.schemeId;
  const closeCase = cases.close;
  const lastSubject = useRef(schemeId);
  useEffect(() => {
    if (lastSubject.current === schemeId) return;
    lastSubject.current = schemeId;
    if (caseSchemeId !== undefined && caseSchemeId !== schemeId) closeCase();
  }, [schemeId, caseSchemeId, closeCase]);
}
