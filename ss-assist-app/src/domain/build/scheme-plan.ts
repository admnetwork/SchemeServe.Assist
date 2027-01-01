import { readRequests, type DocumentKind } from "./documents/requested";
import { rateUnits } from "./ratings/units";
import { notBuilt, type NotBuiltPart } from "./rules/not-built";
import type { SpecPlan } from "./spec-plan";
import type { SpecSection } from "./spec-sections";

// The plan of the whole scheme (slice 11): what Assist builds from a specification, and from which sections. Code reads it from the text, so
// the page shows it before the first model call. The page plan of the model then adds the sections of the questions. A section can be in more
// than one part: a table of the covers can have a question and a price in one row.

export type SchemePart =
  // sectionIds is null before the page plan, because only the model can say which sections ask for something.
  | { kind: "questions"; sectionIds: string[] | null; pages: number }
  | { kind: "rules"; sectionIds: string[]; parts: NotBuiltPart[] }
  | { kind: "endorsements"; sectionIds: string[]; rows: number }
  | { kind: "rating"; sectionIds: string[] }
  | { kind: "documents"; sectionIds: string[]; documents: DocumentKind[] };
export type SchemePartKind = SchemePart["kind"];

// open: the sections that no part uses. Before the page plan, they can still ask for something.
export type SchemePlan = { parts: SchemePart[]; open: string[] };

const isOnly = (kind: string) => (part: NotBuiltPart) => part.kinds.every((one) => one === kind);

export function schemePlan(sections: readonly SpecSection[], plan?: SpecPlan): SchemePlan {
  const inOrder = (ids: Iterable<string>) => {
    const found = new Set(ids);
    return sections.flatMap(({ id }) => (found.has(id) ? [id] : []));
  };
  const { parts } = notBuilt(sections);
  const wordings = parts.filter(isOnly("endorsement"));
  const rules = parts.filter((part) => !isOnly("endorsement")(part));
  const { items } = readRequests(sections);
  const all: SchemePart[] = [
    { kind: "questions", sectionIds: plan === undefined ? null : inOrder(plan.pages.flatMap(({ sectionIds }) => sectionIds)), pages: plan?.pages.length ?? 0 },
    { kind: "rules", sectionIds: inOrder(rules.flatMap(({ sectionIds }) => sectionIds)), parts: rules },
    { kind: "endorsements", sectionIds: inOrder(wordings.flatMap(({ sectionIds }) => sectionIds)), rows: wordings.reduce((sum, { rows, items: listed }) => sum + rows + listed, 0) },
    { kind: "rating", sectionIds: inOrder(rateUnits(sections).groups.flat().map(({ sectionId }) => sectionId)) },
    { kind: "documents", sectionIds: inOrder(items.map(({ unit }) => unit.sectionId)), documents: [...new Set(items.map(({ document }) => document))] },
  ];
  const used = new Set(all.flatMap(({ sectionIds }) => sectionIds ?? []));
  return { parts: all, open: sections.flatMap(({ id }) => (used.has(id) ? [] : [id])) };
}
