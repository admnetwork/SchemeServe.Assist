import { useMemo } from "react";
import type { SchemeItems } from "../../domain/notes/items";
import type { RulesData } from "../rules/useRules";
import type { OpenSchemeState } from "./page";

// The ids of the rules, or null when a rule has no id that Assist can read. Then Assist cannot say that a rule is gone.
function ruleIdsOf({ rules, problems }: RulesData): number[] | null {
  const ids = [...rules.map(({ ruleId }) => ruleId), ...problems.map(({ ruleId }) => ruleId)];
  return ids.includes(null) ? null : (ids as number[]);
}

// The items of the open scheme that can have a note (slice 13 Task 28). After a save of the set, the base has the new set. The lists
// of the rules and of the endorsements come from the rules view, once it read them.
export function useNotesScheme(scheme: OpenSchemeState, rulesData: RulesData | undefined): { opened: object; name: string; items: SchemeItems } | undefined {
  const { openedSet } = scheme;
  const openedName = scheme.subject?.name;
  const notedSet = scheme.editBase?.set ?? openedSet?.set ?? null;
  const notedRules = rulesData?.scheme.schemeId === openedSet?.schemeId ? rulesData : undefined;
  const notesScheme = useMemo(
    () =>
      openedSet && openedName !== undefined
        ? {
            opened: openedSet,
            name: openedName,
            items: {
              schemeId: openedSet.schemeId,
              set: notedSet,
              isPublished: openedSet.version === "published",
              ruleIds: notedRules ? ruleIdsOf(notedRules) : null,
              // SchemeServe can hide the endorsements of another account, so a list of them is then not whole.
              endorsementIds: (!notedRules?.scheme.otherAccount && notedRules?.checkSources.library?.map(({ endorsementLibId }) => endorsementLibId)) || null,
            },
          }
        : undefined,
    [openedSet, openedName, notedSet, notedRules],
  );
  return scheme.status === "opened" ? notesScheme : undefined;
}
