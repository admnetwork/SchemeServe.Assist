import { plural } from "../text";
import type { FindKind, FindPurpose } from "./kinds";
import type { FindState } from "./useFind";

// The words of "Open or find" (slice 19 Task 30). The page shows them, and the chat tool uses the same kinds.

export const FIND_WORDS = {
  title: { open: "Open or find", rules: "Open a scheme to see its rules", submission: "Open a scheme for the submission" } satisfies Record<FindPurpose, string>,
  question: "What do you want to find?",
  // SchemeServe keeps the address of each request, so a name in the search text goes into its log.
  hint: "Type a part of a name, or a whole number. A number finds ids only. A name goes into the address of a SchemeServe request, and SchemeServe keeps the address in its log.",
  hintScheme: "Type a part of the name, or the scheme id.",
  casesOff: "Assist is busy. You can open a case when the run ends.",
  latest: "A case opens at its latest record.",
  earlierRecord: (found: number, latest: number) => `Case record ${found} is not the latest record of its case. The case is open at its latest record, ${latest}.`,
} as const;

// The part of the question for each kind.
export const KIND_FIELD: Readonly<Record<FindKind, string>> = {
  scheme: "Scheme name or id",
  case: "Case id",
  record: "Case record id",
  client: "Client name",
  agent: "Agent name",
};

export const KIND_GROUP: Readonly<Record<FindKind, { title: string; reading: string; none: string }>> = {
  scheme: { title: "Schemes", reading: "Finding schemes", none: "No scheme matches." },
  case: { title: "Case with this case id", reading: "Finding the case", none: "No case that you can see has this id." },
  record: { title: "Case with this case record id", reading: "Finding the case record", none: "No case record has this id." },
  client: { title: "Cases by client name", reading: "Finding clients and their cases", none: "No client matches." },
  agent: { title: "Cases by agent name", reading: "Finding agents and their cases", none: "No agent matches." },
};

// The end of a search in one line, for a screen reader. It names no client and no agent. Undefined while a search runs.
export function searchSummary({ kinds, groups }: FindState): string | undefined {
  const parts = kinds.map((kind) => {
    const group = groups[kind];
    if (group === undefined || group.kind === "reading") return undefined;
    const { title } = KIND_GROUP[kind];
    if (group.kind === "failed") return `${title}: failed.`;
    return `${title}: ${plural(group.schemes.length + group.cases.length, "result", "results")}.`;
  });
  return parts.length === 0 || parts.includes(undefined) ? undefined : parts.join(" ");
}
