import { notBuilt } from "../../domain/build/rules/not-built";
import { schemePlan } from "../../domain/build/scheme-plan";
import type { SectionState } from "../../domain/build/spec-build";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import { isToDecide, openFaults } from "../../domain/build/spec-correct-loop";
import type { SpecSection } from "../../domain/build/spec-sections";
import { sectionMarks, sectionsOf } from "./spec-progress";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// What a specification build does not cover (BU9 of slice 19): one list, with the section of each item. The list says only what code knows.
// A build with an empty list can still miss a part, so no text says that the build is complete.

// - failed, not-run: the section blocks the import until it is built or the person gives a reason.
// - left-out: the person gave the reason. not-built: the model gave it. in-part: the model gave it for a part of the section.
// - skipped: parts of the reply that code did not use. not-seen: the same, for a list or a table that the section did not see.
// - questions: questions of the specification that the build does not have. conditions: its conditions that the build does not have.
// - asks, no-page: the plan put the section on no page.
export type MissingPart =
  | { kind: "failed" | "not-run" | "asks" | "no-page" }
  | { kind: "left-out" | "not-built" | "in-part"; reason: string }
  | { kind: "skipped" | "not-seen" | "questions" | "conditions"; count: number };

// isOnPage: the plan put the section on a page.
export type NotCoveredSection = { sectionId: string; title: string; isOnPage: boolean; blocks: boolean; parts: MissingPart[] };

// The sections on no page with no item in the list: the rules, warnings, and endorsements, which the later steps read, and the sections
// that probably need no build.
// prices: the sections that the rating or the documents read.
export type NoPageCounts = { rules: number; prices: number; noBuild: number };

const isRunning = (state: SectionState, running: readonly string[]) => running.includes(state.sectionId);

const isBlocking = ({ kind }: MissingPart) => kind === "failed" || kind === "not-run";

function partsOf(state: SectionState, { leftOut, work }: SpecBuildState): MissingPart[] {
  const reason = leftOut[state.sectionId];
  if (state.state === "failed" || state.state === "not-run") {
    if (reason !== undefined) return [{ kind: "left-out", reason }];
    // While Assist builds, a section with no call yet is not missing.
    return state.state === "failed" ? [{ kind: "failed" }] : !isBuilding(work) ? [{ kind: "not-run" }] : [];
  }
  const notSeen = (state.joined ?? []).flatMap((one) => (one.kind === "not-seen" ? one.items : [])).length;
  const seen: MissingPart[] = notSeen === 0 ? [] : [{ kind: "not-seen", count: notSeen }];
  if (state.state === "not-built") return [{ kind: "not-built", reason: state.reason }, ...seen];
  const skipped = state.skipped?.length ?? 0;
  return [...(state.notBuilt === null ? [] : [{ kind: "in-part" as const, reason: state.notBuilt }]), ...(skipped === 0 ? [] : [{ kind: "skipped" as const, count: skipped }]), ...seen];
}

const countBy = (ids: readonly string[]) => ids.reduce((counts, id) => counts.set(id, (counts.get(id) ?? 0) + 1), new Map<string, number>());

const counted = (kind: "questions" | "conditions", count: number): MissingPart[] => (count === 0 ? [] : [{ kind, count }]);

// The faults that the correction left, by section. They change during the correction, so they count when no build runs, also after a stop.
// The questions to decide are in decideSections of the build.
export function faultsOf({ corrections, work }: Pick<SpecBuildState, "corrections" | "work">): { missing: Map<string, number>; other: Map<string, number> } {
  const open = corrections === undefined || isBuilding(work) ? [] : openFaults(corrections).filter((fault) => !isToDecide(fault));
  const isMissing = ({ id }: { id: string }) => id.startsWith("missing:");
  return { missing: countBy(open.filter(isMissing).map(({ sectionId }) => sectionId)), other: countBy(open.filter((fault) => !isMissing(fault)).map(({ sectionId }) => sectionId)) };
}

// conditions: the conditions that the replies gave, with their state.
// rated: the sections that the rating has something from, after its reading. Before the reading, each section that can have a rate waits for it.
// Many texts can have a rate, such as a question about the cost of a claim, so a section that the rating did not use comes back to the list.
export function notCovered(spec: SpecBuildState, sections: readonly SpecSection[], conditions: readonly ConditionRecord[], rated?: ReadonlySet<string>): { sections: NotCoveredSection[]; noPage: NoPageCounts } {
  const { plan, leftOutConditions, leftOutAsks } = spec;
  if (spec.build === undefined || plan === undefined) return { sections: [], noPage: { rules: 0, prices: 0, noBuild: 0 } };
  const { running } = sectionMarks(spec);
  const { missing } = faultsOf(spec);
  const states = new Map(sectionsOf(spec).map((state) => [state.sectionId, state]));
  const lostConditions = countBy([...leftOutConditions.map(({ sectionId }) => sectionId), ...conditions.filter(({ state }) => state === "not-built").map(({ sectionId }) => sectionId)]);
  const { parts: ruleParts, noBuild } = notBuilt(sections);
  const ofRules = new Set(ruleParts.flatMap(({ sectionIds }) => sectionIds));
  const ofPrices = new Set(schemePlan(sections).parts.flatMap(({ kind, sectionIds }) => (kind === "documents" || (kind === "rating" && rated === undefined) ? (sectionIds ?? []) : [])).concat([...(rated ?? [])]));
  const asks = new Set(leftOutAsks.map(({ sectionId }) => sectionId));
  const noPage = new Set(plan.notUsed.map(({ sectionId }) => sectionId));
  const isLater = (id: string) => noPage.has(id) && !asks.has(id) && (ofRules.has(id) || ofPrices.has(id) || noBuild.includes(id));
  const listed = sections.flatMap(({ id, title }): NotCoveredSection[] => {
    const state = states.get(id);
    if (state === undefined) return !noPage.has(id) || isLater(id) ? [] : [{ sectionId: id, title, isOnPage: false, blocks: false, parts: [{ kind: asks.has(id) ? "asks" : "no-page" }] }];
    if (isRunning(state, running)) return [];
    const parts = [...partsOf(state, spec), ...counted("questions", missing.get(id) ?? 0), ...counted("conditions", lostConditions.get(id) ?? 0)];
    return parts.length === 0 ? [] : [{ sectionId: id, title, isOnPage: true, blocks: parts.some(isBlocking), parts }];
  });
  const later = [...noPage].filter(isLater);
  const rules = later.filter((id) => ofRules.has(id)).length;
  const prices = later.filter((id) => !ofRules.has(id) && ofPrices.has(id)).length;
  return { sections: listed, noPage: { rules, prices, noBuild: later.length - rules - prices } };
}

// How many points one section has open. A reason of the person closes them, and the section stays in the list.
export const openPartsOf = ({ parts }: Pick<NotCoveredSection, "parts">): number => (parts.some(({ kind }) => kind === "left-out") ? 0 : parts.reduce((sum, part) => sum + ("count" in part ? part.count : 1), 0));
