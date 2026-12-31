import { schemeIdOf } from "../../client/schemes";

// What a person can find in "Open or find" (slice 19 Task 30). This file is the only place that decides it.
// Each administrator can find each kind now (Nic, 2026-12-31). Other roles come later. findableKinds is then the place for
// their limits.

export type FindKind = "scheme" | "case" | "record" | "client" | "agent";

// Why the person opened the search. "rules" and "submission" go on with a scheme, so they find no case.
export type FindPurpose = "open" | "rules" | "submission";

const ALL: readonly FindKind[] = ["scheme", "case", "record", "client", "agent"];

export function findableKinds(purpose: FindPurpose): readonly FindKind[] {
  return purpose === "open" ? ALL : ["scheme"];
}

// The searches of one text. A whole number can be the id of a scheme, of a case, or of a case record. Other text can be a part of
// the name of a scheme, of a client, or of an agent. Blank text has no search.
export function kindsOf(text: string, purpose: FindPurpose): readonly FindKind[] {
  if (text.trim() === "") return [];
  const wanted: readonly FindKind[] = schemeIdOf(text) === undefined ? ["scheme", "client", "agent"] : ["scheme", "case", "record"];
  return findableKinds(purpose).filter((kind) => wanted.includes(kind));
}
