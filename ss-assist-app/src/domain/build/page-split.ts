import type { Section } from "./acturis-parts";
import type { BuildChoices, ChoiceProblem } from "./choices";

// The page split of an Acturis build (slice 11 Task 25): the person can put the questions of two or more sections on one
// page. docs/acturis-conventions.md gives the default under page-per-section, and the limit under multipage-own-page.
//
// A section chooses the page of another section. When that section also uses the page of a third one, all of them go on
// that third page. The page keeps its own title and id, so a choice renames no page.

// The key of a section in BuildChoices.pages. Each section has a unit.
export function sectionId(section: Pick<Section, "unitIds">): string {
  return section.unitIds[0] ?? "";
}

// The index of the section whose page each section uses, and each choice that the build cannot use. canShare tells
// whether a section can have a question outside a MultiPage. names gives the name of each section for a problem text.
export function resolvePageSplit(sections: readonly Pick<Section, "unitIds">[], canShare: readonly boolean[], names: readonly string[], { pages = {} }: BuildChoices): { pageOf: number[]; problems: ChoiceProblem[] } {
  const byId = new Map(sections.map((section, index) => [sectionId(section), index]));
  const problems: ChoiceProblem[] = [];
  const next = new Map<number, number>();
  for (const [from, to] of Object.entries(pages)) {
    const [source, target] = [byId.get(from), byId.get(to)];
    if (source === undefined || target === undefined) {
      problems.push({ kind: "unknown-section", blocks: true, partId: from, message: "A choice for a page names a section that is not in the source." });
    } else if (source !== target && !(canShare[source] && canShare[target])) {
      problems.push({ kind: "page-not-allowed", blocks: true, partId: from, message: `The sections "${names[source]}" and "${names[target]}" cannot share a page. A MultiPage must be the only question on its page.` });
    } else if (source !== target) next.set(source, target);
  }

  // The last section of the chain, or undefined when the chain is a circle.
  const lastOf = (start: number): number | undefined => {
    const seen = new Set<number>();
    let at = start;
    for (let to = next.get(at); to !== undefined; to = next.get(at)) {
      if (seen.has(at)) return undefined;
      seen.add(at);
      at = to;
    }
    return at;
  };
  const pageOf = sections.map((section, index) => {
    const last = lastOf(index);
    if (last === undefined) problems.push({ kind: "page-not-allowed", blocks: true, partId: sectionId(section), message: `The page choices of the section "${names[index]}" lead back to the same section. It keeps its own page.` });
    return last ?? index;
  });
  return { pageOf, problems };
}
