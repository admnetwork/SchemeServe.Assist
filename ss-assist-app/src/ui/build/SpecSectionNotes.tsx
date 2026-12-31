import type { SectionState } from "../../domain/build/spec-build";
import { questionsBesideList, waitsFor } from "../../domain/build/spec-assemble";
import { CALLS_IN_FLIGHT, planNeeds } from "../../domain/build/spec-schedule";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";

// What the row of a section says about the other sections (slice 11 Task 39): the sections that it waits for, and what code
// changed because two sections picked the same system name.

const quoted = (titles: readonly string[]) => titles.map((title) => `"${title}"`).join(" and ");

export const SECTION_NOTE_TEXT = {
  after: (titles: readonly string[]) => `Assist builds this section after ${quoted(titles)}, because it needs the questions there.`,
  needsFailed: (titles: readonly string[]) => `Assist did not start this section, because it needs the questions of ${quoted(titles)}, and that part of the build failed. Go on with the build to try again, or give a reason not to build ${quoted(titles)}.`,
  renamed: (text: string, from: string, to: string) => `Two sections picked the system name ${from}. So the question "${text}" of this section has the system name ${to}.`,
  // SchemeServe does not accept the name of the model.
  freed: (text: string, from: string, to: string, why: "reserved" | "not-accepted" | "repeated") => `${{ reserved: `SchemeServe keeps the system name ${from} for its own use`, "not-accepted": `SchemeServe does not accept the system name ${from} here`, repeated: `The model gave the system name ${from} two times` }[why]}. So the question "${text}" has the system name ${to}.`,
  again: (titles: readonly string[]) => `Assist builds this section again, because it needs the questions of ${quoted(titles)}.`,
  againLater: (titles: readonly string[]) => `This section needs the questions of ${quoted(titles)}. Go on with the build, and Assist builds this section again.`,
  notAgain: (titles: readonly string[]) => `Assist cannot build this section again now, because it needs the questions of ${quoted(titles)}. Build ${quoted(titles)} first, or give a reason not to build ${quoted(titles)}.`,
  needNotSeen: (titles: readonly string[]) => `This section did not see the questions of ${quoted(titles)}. Check its answers against the specification.`,
  // The second call failed, so the questions are where the first reply put them.
  besideList: (questions: readonly string[], tables: readonly string[]) => `A case asks ${questions.length === 1 ? "this question" : "these questions"} of this section one time, on the page: ${questions.map((question) => `"${question}"`).join(", ")}. The section also needs the list ${quoted(tables)}, so ${questions.length === 1 ? "the question" : "the questions"} can belong to each item of it. Check the place of ${questions.length === 1 ? "the question" : "each question"}.`,
  noFreeCall: `Assist builds this section when one of the calls in progress ends. At most ${CALLS_IN_FLIGHT} calls run at the same time.`,
  answersNotSeen: (name: string, answers: readonly string[]) => `This section also gives ${quoted(answers)} as answers for the list ${name}. The section did not see the list ${name}, so Assist did not add them.`,
  questionsNotSeen: (name: string, texts: readonly string[]) => `This section also asks ${quoted(texts)} for the table ${name}. The section did not see the table ${name}, so Assist did not add them. Compare the build with the specification.`,
  same: (text: string, title: string) => `The section "${title}" also asks "${text}". The build has both questions. Keep one of them if they ask for the same thing.`,
} as const;

// The sections of the build that are complete, and all of them, without the ones that the person left out. A
// section that Assist builds again is not complete.
export function completeOf({ build, leftOut, buildsAgain, work }: Pick<SpecBuildState, "build" | "leftOut" | "buildsAgain" | "work">): { done: number; of: number } {
  const sections = (build?.pages ?? []).flatMap((page) => page.sections).filter(({ sectionId, state }) => state === "built" || state === "not-built" || leftOut[sectionId] === undefined);
  const again = new Set([...buildsAgain.map(({ sectionId }) => sectionId), ...(work?.step === "sections" ? [...work.running, ...work.waiting] : [])]);
  return { done: sections.filter(({ sectionId, state }) => (state === "built" || state === "not-built") && !again.has(sectionId)).length, of: sections.length };
}

// The sections that must build before "Run again" of this section can make a call. With none, it can.
export function blocksAgain({ build, plan, leftOut, work, buildsAgain }: SpecBuildState, { sectionId, state }: SectionState): string[] {
  if (work !== undefined || build === undefined || plan === undefined || leftOut[sectionId] !== undefined || (state !== "failed" && state !== "not-built")) return [];
  // "Run again" also makes each second call that waits.
  const again = new Set(buildsAgain.map((one) => one.sectionId));
  return waitsFor(build, planNeeds(plan), leftOut, sectionId).map((need) => need.sectionId).filter((id) => !again.has(id));
}

function textsOf(spec: SpecBuildState, state: SectionState, running: boolean, titleOf: (sectionId: string) => string): string[] {
  const { build, plan, leftOut, work, buildsAgain } = spec;
  const again = buildsAgain.find(({ sectionId }) => sectionId === state.sectionId);
  if (again !== undefined) return [(work === undefined ? SECTION_NOTE_TEXT.againLater : SECTION_NOTE_TEXT.again)(again.needs.map(titleOf))];
  if (running) return [];
  if (state.state === "not-run" && build !== undefined && plan !== undefined && leftOut[state.sectionId] === undefined) {
    const waits = waitsFor(build, planNeeds(plan), leftOut, state.sectionId, buildsAgain.map(({ sectionId }) => sectionId));
    // A failed section that runs again, or that this run will start, can still end well.
    const isInRun = (id: string) => work?.step === "sections" && [...work.running, ...work.waiting, ...buildsAgain.map(({ sectionId }) => sectionId)].includes(id);
    if (waits.length === 0) return isInRun(state.sectionId) && work?.step === "sections" && work.running.length + (work.reading?.atWork ?? 0) >= CALLS_IN_FLIGHT ? [SECTION_NOTE_TEXT.noFreeCall] : [];
    const failed = waits.filter((need) => need.state === "failed" && !isInRun(need.sectionId));
    if (failed.length > 0) return [SECTION_NOTE_TEXT.needsFailed(failed.map(({ sectionId }) => titleOf(sectionId)))];
    return [SECTION_NOTE_TEXT.after(waits.map(({ sectionId }) => titleOf(sectionId)))];
  }
  const joined = "joined" in state ? (state.joined ?? []) : [];
  const blocks = blocksAgain(spec, state).map(titleOf);
  const texts = joined.flatMap((one) => {
    if (one.kind === "need-not-seen") {
      const { questions, tables } = questionsBesideList(build!, state.sectionId, one.sectionIds);
      return [SECTION_NOTE_TEXT.needNotSeen(one.sectionIds.map(titleOf)), ...(questions.length === 0 || tables.length === 0 ? [] : [SECTION_NOTE_TEXT.besideList(questions, tables)])];
    }
    if (one.kind === "not-seen") return one.what === "answers" ? SECTION_NOTE_TEXT.answersNotSeen(one.name, one.items) : SECTION_NOTE_TEXT.questionsNotSeen(one.name, one.items);
    if (one.why !== undefined) return SECTION_NOTE_TEXT.freed(one.text, one.from, one.to, one.why);
    return one.alsoIn === undefined ? SECTION_NOTE_TEXT.renamed(one.text, one.from, one.to) : SECTION_NOTE_TEXT.same(one.text, titleOf(one.alsoIn));
  });
  return blocks.length === 0 ? texts : [SECTION_NOTE_TEXT.notAgain(blocks), ...texts];
}

export function SectionNotes({ spec, state, running, titleOf }: { spec: SpecBuildState; state: SectionState; running: boolean; titleOf: (sectionId: string) => string }) {
  return textsOf(spec, state, running, titleOf).map((text) => (
    <p key={text} className="compare__note">
      {text}
    </p>
  ));
}
