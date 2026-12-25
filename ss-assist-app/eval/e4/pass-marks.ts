// The pass marks of E4 and the judge of one run. Nic approved each mark on 2026-12-24
// (docs/specs/doing/slice-11-build-from-specification-plan.md, Task 23). The worst of three runs must pass each one.

import type { E4KeyScore, KeyMeasure } from "./score-key";

export type PassMarkId = "failedSections" | "missing" | "reasons" | "invented" | "hidden" | "options" | "columns" | "required" | "condition" | "type" | "place" | "wording" | "minutes";
// most is the highest number of faults that passes. For minutes, it is the highest time.
export type PassMark = { id: PassMarkId; name: string; most: number };

export const PASS_MARKS: readonly PassMark[] = [
  { id: "failedSections", name: "Failed sections", most: 0 },
  { id: "missing", name: "Missing questions with no reason", most: 0 },
  { id: "reasons", name: "Missing questions with a wrong reason", most: 0 },
  { id: "invented", name: "Invented questions", most: 0 },
  { id: "hidden", name: "Conditions that wrongly hide a question", most: 0 },
  { id: "condition", name: "Conditions that do not work", most: 0 },
  { id: "options", name: "Lists with wrong options", most: 0 },
  { id: "columns", name: "Missing columns of a claims table", most: 0 },
  { id: "required", name: "Wrong required flags", most: 0 },
  { id: "type", name: "Wrong answer types", most: 2 },
  { id: "place", name: "Wrong places", most: 2 },
  { id: "wording", name: "Changed wordings with the same meaning", most: 3 },
  { id: "minutes", name: "Minutes", most: 15 },
];

// durationMs is the time that the person waits, or null when it is not known. suggestionsProblem says why the run has no full
// list of suggestions. The time of such a run does not show that a full run is in the limit.
export type RunFacts = { complete: boolean; failedSections: readonly string[]; durationMs: number | null; suggestionsProblem?: string | null };

// to-check: a person decides. For the wording, the person accepts each text of toCheck. For the reasons, the person says if
// each reason is right: to ask the underwriter is a good result, unless the build could clearly make the question.
export type PassMarkResult = PassMark & { state: "pass" | "fail" | "to-check"; found: number | null; about: string[] };

export function judgePassMarks(score: E4KeyScore, { complete, failedSections, durationMs, suggestionsProblem = null }: RunFacts): PassMarkResult[] {
  // A requirement that is missing or not judged does not pass, so it counts as a fault. A missing one with a reason counts
  // in the mark for the reasons only.
  const explained = score.missingWithReason.map(({ ref }) => ref);
  const faults = ({ failed, notJudged }: KeyMeasure) => [...failed, ...notJudged].map(({ ref }) => ref).filter((ref) => !explained.includes(ref.split(":")[0]!));
  // One table can serve two requirements, and it has one wording.
  const wordings = [...new Map(score.matches.filter(({ by }) => by !== "text").map((match) => [match.built, match.ref])).values()];
  const about: Record<Exclude<PassMarkId, "minutes">, string[]> = {
    failedSections: [...failedSections, ...(complete ? [] : ["The run is not complete"])],
    missing: score.missingWithoutReason.map(({ ref }) => ref),
    reasons: explained,
    invented: score.invented.map(({ name }) => name),
    hidden: score.wronglyHidden.map(({ ref }) => ref),
    condition: faults(score.condition),
    options: faults(score.options),
    // The ref of a column is that of its table, a colon, and the name of the column.
    columns: faults(score.columns),
    required: faults(score.required),
    type: faults(score.type),
    place: faults(score.place),
    wording: wordings,
  };
  return PASS_MARKS.map((mark): PassMarkResult => {
    if (mark.id === "minutes") {
      const minutes = durationMs === null ? null : durationMs / 60_000;
      const isInLimit = minutes !== null && minutes <= mark.most;
      return { ...mark, state: !isInLimit ? "fail" : suggestionsProblem === null ? "pass" : "to-check", found: minutes, about: suggestionsProblem === null ? [] : [suggestionsProblem] };
    }
    const refs = about[mark.id];
    if (mark.id === "reasons") return { ...mark, state: refs.length > 0 ? "to-check" : "pass", found: refs.length, about: refs };
    const isOpen = mark.id === "wording" && score.toCheck.length > 0;
    return { ...mark, state: refs.length > mark.most ? "fail" : isOpen ? "to-check" : "pass", found: refs.length, about: refs };
  });
}
