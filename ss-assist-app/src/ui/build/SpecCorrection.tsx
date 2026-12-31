import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { compareBuild, matchesOf, unlistedAnswers, type SectionComparison, type Unsure } from "../../domain/build/spec-compare";
import { faultId, type CorrectionChange, type FieldView, type NotKept, type Refused } from "../../domain/build/spec-correct";
import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import type { GivenText } from "../../domain/build/spec-given-text";
import { MAX_ROUNDS, isToDecide, openFaults, type CorrectionState, type OpenCause } from "../../domain/build/spec-correct-loop";
import { typeWords, withoutNames } from "../../domain/build/spec-fault-words";
import { readOptions, type OptionProblem } from "../../domain/build/spec-given-options";
import type { WordsTarget } from "../../domain/build/spec-words";
import { partsNotChecked, type CompareRow, type DecideRow, type NotUsed, type PartsNotChecked, type Unclear } from "../../domain/build/spec-not-checked";
import type { PlaceDoubt, PlaceMove, PlaceStay } from "../../domain/build/spec-place";
import type { RequiredChange } from "../../domain/build/spec-required";
import type { Checklist, ChecklistSection } from "../../domain/build/spec-checklist";
import { textNotChecked } from "../../domain/build/spec-checklist-text";
import type { SpecSection } from "../../domain/build/spec-sections";
import { MAX_OPTION_CHARS, plainWords } from "../../domain/build/spec-texts";
import type { ApplyProblem } from "../../domain/change/apply";
import type { QuestionSet } from "../../domain/question-set/types";
import { problemText } from "../change-problems";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { SpecWords } from "./SpecWords";
import { SECTION_NOTE_TEXT } from "./SpecSectionNotes";

// The correction of a build for the person (slice 11 Task 33): what Assist changed, the faults that stay with the reason of
// the model, and what only a person can judge. Each line names a question by its text, because an underwriter does not
// know the form names. The values before and after come from the question set, not from the model.

const said = (words: readonly string[]) => words.map((text) => `"${text.trim()}"`).join(" and ");

export const CORRECTION_TEXT = {
  title: "Compare with the specification",
  working: (round: number, n: number, of: number, title: string) => `Assist corrects the build. Round ${round} of at most ${MAX_ROUNDS}, section ${n} of ${of}: "${title}".`,
  canCheck: (count: number) => `check ${plural(count, "fault that stays", "faults that stay")}`,
  left: (count: number) => `${plural(count, "fault stays", "faults stay")}.`,
  clean: "Assist found no fault that stays.",
  cleanInPart: "Assist found no fault that stays in the sections that it compared.",
  unchecked: "Sections that Assist did not check",
  noPage: (count: number) => `${plural(count, "section is", "sections are")} on no page. The list is in "Sections on no page".`,
  uncheckedLead: "Compare these sections with the build yourself.",
  readAgain: "Read the text of these sections again",
  refused: (questions: number, parts: number) => `Assist refused ${[...(questions === 0 ? [] : [plural(questions, "question", "questions")]), ...(parts === 0 ? [] : [`${plural(parts, "part", "parts")} of a question`])].join(" and ")} that the model read in the text, because the words of the specification do not support them.`,
  refusedList: "Questions that Assist refused",
  textLeft: "Text that Assist did not compare",
  textLeftLead: "This text is beside a table of questions. Look for a question in it that the build does not have.",
  changed: "Changed by Assist to follow the specification",
  open: "Faults that stay",
  openLead: "The build does not agree with the specification here. Read each one. A list with no options blocks the import. The other points do not block it. Assist can also be wrong about a fault.",
  causes: {
    "call-failed": "Assist did not correct this, because the call to the model failed.",
    unreadable: "Assist did not correct this, because it could not read the reply of the model.",
    "not-kept": "The model gave a correction, but Assist did not use it. The list of the corrections that Assist did not use says why.",
    refused: "The model gave a change that Assist refused. The list of the corrections that Assist did not use says why.",
    "no-reason": "Assist did not correct this, and the model gave no reason.",
    "not-tried": "Assist did not send this fault to the model.",
    "not-again": "Assist did not send this fault to the model again after a question changed.",
    given: "You gave the options of this list, so Assist does not change it.",
  } satisfies Record<OpenCause, string>,
  oldReason: "The model gave the next reason before a question of the build changed, so it can be out of date.",
  again: "Try again to correct the faults",
  unlisted: "The specification does not list these answers. Check them.",
  // place is empty when no other list has the same text.
  optionsLabel: (question: string, place = "") => `Options of "${question}"${place}, one on each line`,
  addOptions: "Add the options",
  optionProblem: (problem: OptionProblem): string => (problem.kind === "empty" ? "Type one option or more." : problem.kind === "repeated" ? `"${problem.option}" is there two times. Remove one of them.` : problem.kind === "long" ? `An option can have at most ${MAX_OPTION_CHARS} characters. Make this one shorter: "${problem.option}".` : `"${problem.option}" is not an answer. Remove it.`),
  optionsAdded: (question: string, count: number) => `You added ${plural(count, "option", "options")} to "${question}".`,
  given: "Options that you gave",
  givenLead: "These options come from you, not from the specification. Assist does not change them. Assist loses them when you load another file or reference, or reload this page.",
  unsure: "Questions for you to compare",
  unsureLead: "Assist cannot say if these questions are the same.",
  notChecked: (decide: number, compare: number) => `Parts that Assist cannot check: ${decide} to decide, ${compare} to compare`,
  notCheckedStatus: (decide: number, compare: number) => `Assist cannot check some parts: ${decide} to decide, ${compare} to compare.`,
  decide: "Parts to decide",
  notCorrected: (reason: string) => `The model did not change it, and it says: "${reason}"`,
  toDecide: (count: number) => `Go to the ${count === 1 ? "part" : `${count} parts`} to decide`,
  decideLead: "The build can be wrong here. Read each one, and compare it with the specification. These points do not block the import.",
  decideShows: (shows: string) => `The build shows it only when ${shows}.`,
  optional: (sentence: string, questions: string) => `The specification says: "${sentence}" The build has these questions as optional, and Assist did not find words of the specification that call them optional: ${questions}. Check if each one must be required.`,
  keptLabel: (count: number) => `the ${plural(count, "question", "questions")} for which SchemeServe decides if an answer is required`,
  notUsedLabel: (count: number) => `the ${plural(count, "group", "groups")} of words that Assist did not use`,
  compareLabel: (count: number) => `the ${plural(count, "part", "parts")} to compare`,
  policyCovers: (names: string) => `Assist keeps a cover without an amount with the policy: ${names}.`,
  compareLead: "Each question has a condition in the specification and in the build. Assist cannot read if they say the same.",
  asked: (words: readonly string[]) => `The words of the specification for the condition: ${said(words)}`,
  askedSentence: (words: readonly string[]) => `Assist found no words for the condition. The sentence of the question in the specification: ${said(words)}`,
  built: (shows: string) => `Build: it shows only when ${shows}.`,
  sameColumns: (columns: string) => `The same applies to these columns: ${columns}.`,
  notMoved: "Questions that can belong to each item",
  notMovedLead: "Assist did not move these questions. Each one is asked one time for the policy. You can ask for it in the table in the chat.",
  notSaid: {
    type: (count: number) => `The specification does not give the type of the answer for ${plural(count, "question", "questions")}.`,
    required: (count: number) => `The specification does not say if ${count === 1 ? "1 question is" : `${count} questions are`} required.`,
  },
  notSaidLabel: {
    type: (count: number) => `the ${plural(count, "question", "questions")} with no type in the specification`,
    required: (count: number) => `the ${plural(count, "question", "questions")} with no required setting in the specification`,
  },
  notUsed: "Corrections that Assist did not use",
} as const;

export { typeWords };
const answersOf = ({ options }: FieldView) => (options.length === 0 ? "no answers to choose" : `the answers ${options.join(", ")}`);

// The answers that a correction gave to a question.
function newAnswers(change: CorrectionChange): string[] {
  if (change.kind === "added") return change.after.options;
  return change.kind === "changed" ? change.after.options.filter((option) => !change.before.options.includes(option)) : [];
}

function changeText(change: CorrectionChange): string {
  switch (change.kind) {
    case "added":
      return `Assist added "${change.after.text}".`;
    case "removed":
      return `Assist removed "${change.before.text}".`;
    case "condition":
      return change.after === null ? `"${change.text}" now always shows. Before, it showed only when ${change.before}.` : `"${change.text}" now shows only when ${change.after}.${change.before === null ? "" : ` Before, it showed when ${change.before}.`}`;
    case "changed": {
      const { before, after } = change;
      const texts = [
        ...(before.text === after.text ? [] : [`"${before.text}" is now "${after.text}".`]),
        ...(before.type === after.type ? [] : [`"${after.text}" had ${typeWords(before.type)} as its answer. It now has ${typeWords(after.type)}.`]),
        ...(before.options.join("\n") === after.options.join("\n") ? [] : [`"${after.text}" had ${answersOf(before)}. It now has ${answersOf(after)}.`]),
      ];
      return texts.length === 0 ? `Assist made "${after.text}" again with the same words.` : texts.join(" ");
    }
  }
}

const requiredText = ({ text, required, note }: RequiredChange) => `"${text}" is now ${required ? "required" : "optional"}.${note === undefined ? "" : ` ${note}`}`;

// One line for each section, because the model often changes all the questions of a list.
function givenTextLines(texts: readonly GivenText[], from: (sectionId: string) => string): string[] {
  return [...new Set(texts.map(({ sectionId }) => sectionId))].map((sectionId) => {
    const own = texts.filter((one) => one.sectionId === sectionId);
    return `The specification gives the text of ${own.length === 1 ? "this question" : "these questions"}, so Assist put it back: ${own.map(({ from: old, text }) => `"${text}" in place of "${old}"`).join(", ")}.${from(sectionId)}`;
  });
}

const placeText = ({ text, tableText, because, isClear, withCover, named }: PlaceMove) => named !== undefined ? `"${text}" is now asked for each item of "${tableText}", because the specification asks about one item: "${named}".` : withCover !== undefined ? `"${text}" is now asked for each item of "${tableText}", because it depends on "${withCover}", which moved there.` : `"${text}" is now asked for each item of "${tableText}", because ${because === null ? "the specification asks it for each item" : `"${because}" is there`}.${isClear ? "" : " The specification does not say clearly if this cover is for each item or for the whole policy."}`;

const NOT_MOVED_WORDS: Readonly<Record<PlaceDoubt["why"], string>> = {
  "name-in-use": "another question there has the same system name",
  "name-reserved": "SchemeServe keeps the system name that it would get",
  "asked-there": "a question there has the same text",
  "which-table": "it is not clear which table has these items",
  "used-elsewhere": "it has a condition, or a question outside the table needs it",
  "missing-dependent": "another question of the specification needs it, and the build does not have that question",
  "not-clear": "it is not clear that each item needs its own answer",
  "words-differ": "the specification also has words that give it to the whole policy",
  grid: "Assist moves a question only to a table with a page for each item",
  "unsure-dependent": "a question outside the table can need it, and Assist cannot match that question with the specification for certain",
  "less-certain": "Assist then cannot match each question with the specification for certain",
  checks: "the question set then has more faults",
};
const coverNames = (covers: readonly { text: string; dependents?: string[] }[]) => covers.map(({ text, dependents = [] }) => `"${text}"${dependents.length === 0 ? "" : ` (with ${quoted(dependents)})`}`).join(", ");
// The covers of a general sentence with no sum insured or value need less attention, so they come last and in one line.
function notMovedTexts(doubts: readonly PlaceDoubt[], from: (sectionId: string) => string): Line[] {
  const isOther = ({ isGeneral, hasAmount, isAmount }: PlaceDoubt) => isGeneral === true && hasAmount !== true && isAmount !== true;
  const others = doubts.filter(isOther);
  const single = (list: readonly PlaceDoubt[]) => list.map((doubt) => lineOf(notMovedText(doubt) + from(doubt.sectionId), doubt.sectionId, doubt.given?.names ?? [doubt.name], doubt.given === undefined ? doubt.text : ofAll([doubt.text, ...(doubt.dependents ?? [])])));
  const own = doubts.filter((doubt) => !isOther(doubt));
  const first = [...own.filter(({ isGeneral }) => isGeneral === true), ...own.filter(({ isGeneral }) => isGeneral !== true)];
  if (others.length < 2) return single([...first, ...others]);
  const names = coverNames(others);
  const text = `These covers are asked one time for the policy: ${names}. But the specification says in general that cover is for each item. Assist did not move them, because no sum insured or value shows that one of them is for each item. Check each one.`;
  return [...single(first), lineOf(text, undefined, others.map(({ name }) => name), ofAll(others.map((one) => one.text)))];
}
// The line for some questions of one section. quotes has the words of the specification that the line is about.
const lineOf = (text: string, sectionId: string | undefined, about: readonly string[], of: string, quotes: readonly string[] = []): Line => ({ text, words: { ...(sectionId === undefined ? {} : { sectionId }), about, quotes }, of });
const ofAll = (questions: readonly string[]) => questions.join(", ");
function unclearText({ words, questions }: Unclear): string {
  if (words.length === 0) return `${questions.length === 1 ? "This question does" : "These questions do"} not say what ${questions.length === 1 ? "it is" : "they are"} about: ${quoted(questions)}.`;
  const named = words.map((word) => `"${word}"`).join(" and ");
  return `${questions.length === 1 ? "This question does" : "These questions do"} not say who or what ${named} ${words.length === 1 ? "means" : "mean"}: ${quoted(questions)}.`;
}
function stayedText(table: string, own: readonly string[]): string {
  return `Assist asks other questions of the same section for each item of "${table}". But it asks ${own.length === 1 ? "this question" : "these questions"} one time for the policy: ${quoted(own)}. Check if each item needs its own answer.`;
}
// One line for each table.
function stayedTexts(stayed: readonly PlaceStay[]): Line[] {
  return [...new Set(stayed.map(({ tableText }) => tableText))].map((table) => {
    const own = stayed.filter(({ tableText }) => tableText === table);
    const texts = own.map(({ text }) => text);
    return lineOf(stayedText(table, texts), undefined, own.map(({ name }) => name), ofAll(texts));
  });
}
function notMovedText({ text, tableText, because, why, isGeneral, hasAmount, isAmount, dependents = [], stops, given }: PlaceDoubt): string {
  const items = `each item${tableText === null ? "" : ` of "${tableText}"`}`;
  if (isGeneral === true) return `"${text}" is asked one time for the policy${dependents.length === 0 ? "" : `, with ${quoted(dependents)}`}. But the specification says in general that cover is for ${tableText === null ? "each item" : items}. Assist did not move ${dependents.length === 0 ? "it" : "them"}, because ${why === "not-clear" && hasAmount !== true && isAmount !== true ? "no sum insured or value shows that this cover is for each item" : NOT_MOVED_WORDS[why]}.`;
  if (given !== undefined) return `A table of the specification has "${given.heading}: ${given.words}" for "${given.cover}". ${dependents.length === 0 ? "This question is" : "These questions are"} asked one time for the policy: ${quoted([text, ...dependents])}. Assist did not move ${dependents.length === 0 ? "it" : "them"}, because ${NOT_MOVED_WORDS[why]}.`;
  if (because !== null && stops !== undefined) {
    const reasons = [...(stops.hasCondition ? ["it has a condition of its own"] : []), ...(stops.questions.length === 0 ? [] : [`${quoted(stops.questions)} ${stops.questions.length === 1 ? "is asked one time for the policy and shows" : "are asked one time for the policy and show"} only for an answer of "${text}"`])];
    return `"${text}" is asked one time for the policy, but its amount "${because}" is asked for ${items}. So one answer decides for all the items. Assist did not move it, because ${reasons.join(", and ")}.`;
  }
  const sign = because !== null ? `it shows "${because}" for ${items}` : why === "not-clear" ? `its row in the specification has words about ${items}` : `the specification asks it for ${items}`;
  return `"${text}" is asked one time for the policy, but ${sign}. Assist did not move it, because ${NOT_MOVED_WORDS[why]}.`;
}

const quoted = (texts: readonly string[]) => texts.map((text) => `"${text}"`).join(", ");

function unsureText({ why, item, built, totalOf }: Unsure, model: ChecklistSection["model"], place: string | null): string {
  // A row that code cannot read can have no question in the build that looks like it.
  if (why === "unread-text" && item !== null) return `Assist cannot read this row of the specification: "${item.text}".${built.length === 0 ? " Compare it with the build." : ` The build has ${quoted(built.map(({ text }) => text))}.`}`;
  const has = `The build has ${quoted(built.map(({ text }) => text))}`;
  if (why === "total" && totalOf !== undefined) return `${quoted(built.map(({ text }) => text))} is an extra question. Assist did not find it in the specification. It can be calculated from "${totalOf.text}" of each item of "${totalOf.tableText}". Remove it if nobody must type the total.`;
  if (why === "two-times") return `${has}. They can be one question, because the specification asks for it in two places. Keep one of them if they ask for the same fact.`;
  if (item === null && model?.state === "read") return `${has}. The model did not find it in the specification, but it can come from other words of the text.`;
  if (item === null) return `${has}. Assist did not find it in the tables of the specification, but it can come from the other text.`;
  const asks = `The specification asks "${item.text}".`;
  if (place !== null) return `"${item.text}" has the same text in the specification and in the build. Assist is not certain of its place: the build asks it for each item of "${place}". Check if each item needs its own answer.`;
  if (why === "same") return `${asks} ${has}, and the model says that this question already asks for it.`;
  return why === "repeated" ? `${asks} ${has}, so more than one question can be the right one.` : why === "other-section" ? `${asks} ${has} from another section.` : `${asks} ${has}.`;
}

const UNKNOWN = "a question that the build does not have";
const PART_WORDS = { text: "the text", type: "the answer type", options: "the answers" } as const;

// Why Assist did not check a section. missing is a section that the compare does not have, because the compare failed.
function uncheckedText(title: string, state: SectionComparison["state"] | "missing", model: ChecklistSection["model"]): string | null {
  if (state === "compared" || state === "not-read") {
    if (model?.state === "failed") return `Assist did not check the text of "${title}". ${model.why}`;
    if (model?.state === "not-run") return `Assist did not check the text of "${title}", because the model did not read it yet.`;
    if (model?.state === "read" && state === "not-read") return model.refused.length > 0 ? `Assist refused each question that the model read in the text of "${title}". The list of the refused questions says why.` : `The model found no question in the text of "${title}".`;
  }
  switch (state) {
    // The caller counts the sections on no page. "Sections on no page" (SpecPlan.tsx) has their titles.
    case "compared":
    case "not-in-plan":
      return null;
    case "not-read":
      return `Assist can read no table of questions in "${title}".`;
    case "no-result":
      return `Assist has no result for "${title}".`;
    case "missing":
      return `Assist could not compare "${title}".`;
  }
}

const REFUSED_WORDS = { "no-quote": "its words are not in the text", "other-words": "its words in the text are about something else", "long-quote": "its words in the text are too long for one question", "not-asked": "the text says that it is not needed", "two-times": "the model gave it two times, with different parts", "taken-back": "a later sentence of the specification takes it back", "change-unclear": "a later sentence of the specification changes it, and Assist cannot read how. Compare it with the build", "changes-earlier": "it only changes a question of an earlier section", "in-one-box": "the text asks for it in one question with other facts" } as const;
const DROPPED_WORDS = { options: "answers", required: "required setting", general: "sentence", condition: "condition", place: "place" } as const;

// Words that the model read and that code did not use, with all the questions and sections that they are for.
function notUsedText({ part, text, questions, sectionIds, built }: NotUsed, titleOf: (sectionId: string) => string): string {
  const words = part === "general" ? `This sentence is about all questions, so Assist changed no setting from it: "${text}" Check which questions are required.` : built !== undefined ? `${quoted(questions)}: the build has ${questions.length === 1 ? "it" : "them"} as ${built}. Assist did not use the words that the model read for the required setting: "${text}".` : `${quoted(questions)}: Assist did not use the ${DROPPED_WORDS[part]} that the model read: "${text}".`;
  return `${words} ${sectionIds.length === 1 ? "Section" : "Sections"} ${quoted(sectionIds.map(titleOf))}.`;
}

// What code did not take from the questions of the model: the questions, and the count of the parts of a question that stays.
function refusedReads({ sections }: Checklist): { sectionId: string; questions: string[]; parts: number }[] {
  return sections.flatMap(({ sectionId, model }) => {
    if (model?.state !== "read") return [];
    // The questions whose words ask for nothing are in a closed list of the plan view (NotUsed in SpecPlan.tsx).
    return [{ sectionId, questions: model.refused.flatMap((one) => (one.why === "no-ask" ? [] : [{ ...one, why: one.why }])).map(({ text, why, sentence }) => `"${text}": ${REFUSED_WORDS[why]}${sentence === undefined ? "." : `: "${sentence}"`}`), parts: model.dropped.length }];
  });
}

// The problem in plain words. problemText uses form names, so each one becomes the text of its question. SchemeServe keeps
// some names, and the person must see such a name to understand the reason.
function problemWords(problem: ApplyProblem, texts: ReadonlyMap<string, string>): string {
  const textOf = (name: string) => (texts.has(name) ? `"${texts.get(name)}"` : UNKNOWN);
  switch (problem.kind) {
    case "name-reserved":
      return `SchemeServe keeps the system name "${problem.formName}" for its own use, so ${textOf(problem.formName)} cannot have it.`;
    case "name-refused":
      return `The system name that the model gave ${textOf(problem.formName)} is in use.`;
    case "name-has-whitespace":
      return `The system name that the model gave ${textOf(problem.formName)} has a space.`;
    case "name-case-only":
      return `The system names of ${textOf(problem.formName)} and of ${texts.has(problem.existing) ? textOf(problem.existing) : "another question"} differ only in capital letters. SchemeServe cannot tell them apart.`;
    case "question-not-found":
    case "column-not-found":
      return `The correction names ${UNKNOWN}.`;
    default:
      return "page" in problem ? "SchemeServe does not accept the page of the correction." : withoutNames(problemText(problem), texts);
  }
}

// Why code refused changes, with the questions. Each reason comes one time.
function refusedTexts(refused: readonly Refused[], textOf: (name: string) => string, texts: ReadonlyMap<string, string>): string[] {
  const listOf = (isOwn: (one: Refused) => boolean) => [...new Set(refused.filter(isOwn).map(({ name, text, parts }) => `${parts === undefined ? "" : `${parts.map((part) => PART_WORDS[part]).join(" and ")} of `}${text === undefined ? textOf(name) : `"${text}"`}`))].join(", ");
  const reasons: [string, (one: Refused) => boolean][] = [
    ["Assist refused a change that no fault asks for", ({ why }) => why === "no-fault" || why === "not-invented" || why === "no-missing"],
    ["The model gave a change and also a reason not to make it, so Assist did not make it", ({ why }) => why === "has-reason"],
    ["The correction does not say clearly which question it means", ({ why }) => why === "unclear-name"],
    ["The table needs this column to tell its rows apart, so Assist kept it", ({ why }) => why === "key-column"],
    ["This question asks for more than the missing fact, so Assist did not use it as the question for that fact", ({ why }) => why === "one-of-more"],
    ["A question cannot become a table here, and a table cannot become a question", ({ why }) => why === "table-type"],
  ];
  const notApplied = refused.flatMap(({ why, name, text, problems = [] }) => {
    if (why !== "not-applied") return [];
    const all = new Map([...texts, ...(text === undefined ? [] : [[name, text] as const])]);
    return [`SchemeServe does not accept ${text === undefined ? textOf(name) : `"${text}"`}. ${[...new Set(problems.map((problem) => problemWords(problem, all)))].join(" ")}`.trim()];
  });
  return [...new Set(notApplied), ...reasons.flatMap(([words, isOwn]) => (refused.some(isOwn) ? [`${words}: ${listOf(isOwn)}.`] : []))];
}

function notUsedTexts(notKept: NotKept | null, refused: readonly Refused[], texts: ReadonlyMap<string, string>): string[] {
  const textOf = (name: string) => (texts.has(name) ? `"${texts.get(name)}"` : UNKNOWN);
  const names = (list: readonly string[]) => list.map(textOf).join(", ");
  const reasons: string[] = [];
  if (notKept !== null) {
    const { kind } = notKept;
    if (kind === "not-applied") {
      // The text of the build wins, because a new version can give a question another text.
      const all = new Map([...Object.entries(notKept.texts), ...texts]);
      reasons.push(`SchemeServe does not accept the correction. ${[...new Set(notKept.problems.map((problem) => problemWords(problem, all)))].join(" ")}`);
    } else if (kind === "check-failed") reasons.push("A check of the question set then fails.");
    else if (kind === "condition-lost") reasons.push(`These questions then no longer show at the right time: ${names(notKept.names)}.`);
    else if (kind === "match-lost") reasons.push(`Assist then no longer finds these questions of the specification: ${names(notKept.names)}.`);
    else reasons.push(kind === "worse" ? "The build then has more faults." : "It corrects no fault.");
  }
  return [...reasons, ...refusedTexts(refused, textOf, texts)];
}

const NO_PARTS: PartsNotChecked = { decide: [], compare: [], optional: [], policyCovers: [], besideTable: [], unclear: [], unclearGiven: [], kept: [], notUsed: [], notUsedClosed: [], notSaid: [], counts: { decide: 0, compare: 0 } };

// twice: the questions that two sections built. They have their own list (SpecAskedTwice.tsx).
type Props = { corrections: CorrectionState; sections: readonly SpecSection[]; twice?: readonly TwiceGroup[]; off: boolean; canCorrectAgain: boolean; onCorrectAgain: () => void; canReadAgain: boolean; onReadAgain: () => void; onAddOptions: AddOptions };

// Adds the options to the question with this form name, or gives why SchemeServe does not take them.
type AddOptions = (name: string, question: string, options: string[]) => NotKept | null;

export function SpecCorrection({ corrections, sections, twice = [], off, canCorrectAgain, onCorrectAgain, canReadAgain, onReadAgain, onAddOptions }: Props) {
  const id = useId();
  const { texts: givenTexts, required, moves, notMoved, stayed, given, changes, problems, build, checklist } = corrections;
  const faults = useMemo(() => openFaults(corrections), [corrections]);
  const open = faults.filter((fault) => !isToDecide(fault));
  // The reason of the model for a fault that is in the parts to decide.
  const reasonOf = (name: string) => {
    const reason = faults.find((fault) => isToDecide(fault) && fault.id.endsWith(`:${name}`))?.reason;
    return reason == null ? "" : ` ${CORRECTION_TEXT.notCorrected(withoutNames(reason, texts, true))}`;
  };
  const compared = useMemo(() => compareBuild(checklist, build), [checklist, build]);
  const texts = useMemo(
    () => new Map(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => [[question.formName ?? "", question.text ?? ""] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.text ?? ""] as const)])),
    [build],
  );
  const titleOf = (sectionId: string) => sections.find((section) => section.id === sectionId)?.title ?? sectionId;
  const from = (sectionId: string) => ` Section "${titleOf(sectionId)}".`;
  const items = useMemo(() => new Map(matchesOf(checklist, build).map(({ item, built }) => [built.name, item])), [checklist, build]);
  const hasUnlisted = (change: CorrectionState["changes"][number]) => unlistedAnswers(newAnswers(change), items.get(change.name)).length > 0;
  const models = new Map(checklist.sections.map(({ sectionId, model }) => [sectionId, model]));
  const tables = new Map<string, string>(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, question.text ?? ""] as const)));
  // The table of a question that has the text of the specification. Only its place is then not certain.
  const placeOnly = ({ why, item, built }: Unsure) => (why === "reworded" && item !== null && built.length === 1 && plainWords(item.text) === plainWords(built[0]!.text) ? (tables.get(built[0]!.name) ?? null) : null);
  const hasMoved = new Set(moves.map(({ name }) => name));
  // "Changed by Assist" has a line for a question that code moved.
  const isSaid = (one: Unsure) => placeOnly(one) !== null && hasMoved.has(one.built[0]!.name);
  const twiceNames = twice.map(({ questions }) => new Set(questions.flatMap(({ copies }) => copies.map(({ name }) => name))));
  const isTwice = ({ built }: Unsure) => built.length > 1 && twiceNames.some((names) => built.every(({ name }) => names.has(name)));
  const unsure = compared.flatMap(({ sectionId, unsure: list }) => list.filter((item) => !isSaid(item) && !isTwice(item)).map((item) => lineOf(unsureText(item, models.get(sectionId), placeOnly(item)) + from(sectionId), sectionId, item.item === null ? item.built.map(({ name }) => name) : [item.item.id], item.item?.text ?? ofAll(item.built.map(({ text }) => text)))));
  const refused = refusedReads(checklist);
  const refusedQuestions = refused.flatMap(({ sectionId, questions }) => questions.map((text) => text + from(sectionId)));
  const refusedParts = refused.reduce((sum, one) => sum + one.parts, 0);
  const parts = useMemo(() => {
    try {
      return partsNotChecked(checklist, build, { notMoved, stayed });
    } catch {
      // The list of the pages says that this check did not run (SpecBuild.tsx).
      return NO_PARTS;
    }
  }, [checklist, build, notMoved, stayed]);
  const notUsedLine = (row: NotUsed) => lineOf(notUsedText(row, titleOf), row.sectionIds[0], [], row.questions.length === 0 ? row.text : ofAll(row.questions), [row.text]);
  const decide: Line[] = [
    ...parts.decide.map((row) => lineOf(decideText(row) + reasonOf(row.name) + from(row.sectionId), row.sectionId, [row.name], row.text)),
    ...parts.optional.map(({ sentence, questions }) => lineOf(CORRECTION_TEXT.optional(sentence, quoted(questions)), undefined, [], ofAll(questions), [sentence])),
    ...parts.notUsed.map(notUsedLine),
    ...parts.unclear.map((row) => lineOf(`A broker reads each question alone. ${unclearText(row)}${from(row.sectionId)}`, row.sectionId, row.questions, ofAll(row.questions))),
  ];
  const renamed = corrections.renamed.flatMap((one) => (one.kind === "renamed" && one.why !== undefined ? [SECTION_NOTE_TEXT.freed(one.text, one.from, one.to, one.why) + from(one.sectionId)] : []));
  const changeLine = (change: CorrectionState["changes"][number]) => {
    const text = changeText(change) + (hasUnlisted(change) ? ` ${CORRECTION_TEXT.unlisted}` : "") + from(change.sectionId);
    // The build does not have a removed question, so there is nothing to look for.
    return change.kind === "removed" ? text : lineOf(text, change.sectionId, [change.name], change.kind === "condition" ? change.text : change.after.text);
  };
  const changed = [
    ...givenTextLines(givenTexts, from),
    ...moves.map((move) => lineOf(placeText(move) + from(move.sectionId), move.sectionId, [move.name], move.text, move.named === undefined ? [] : [move.named])),
    ...required.map((change) => requiredText(change) + from(change.sectionId)),
    ...changes.map(changeLine),
    ...renamed,
  ];
  const notUsed = problems.map(({ sectionId, notKept, refused }) => `Section "${titleOf(sectionId)}": ${notUsedTexts(notKept, refused, texts).join(" ")}`);
  const emptyLists = new Map(compared.flatMap(({ faults }) => faults.flatMap((fault) => (fault.kind === "no-options" ? [[faultId(fault), fault] as const] : []))));
  const places = listPlaces([...emptyLists.values()], build.set);
  const states = new Map(compared.map(({ sectionId, state }) => [sectionId, state]));
  const noPage = sections.filter(({ id: sectionId }) => states.get(sectionId) === "not-in-plan").length;
  const unchecked = [...sections.flatMap(({ id: sectionId, title }) => uncheckedText(title, states.get(sectionId) ?? "missing", models.get(sectionId)) ?? []), ...(noPage === 0 ? [] : [CORRECTION_TEXT.noPage(noPage)])];
  const textLeft = checklist.sections.filter(({ sectionId }) => states.get(sectionId) === "compared").flatMap((section) => textNotChecked(section).map((text) => `"${text}"${from(section.sectionId)}`));
  return (
    <section className="export-card" aria-labelledby={id}>
      <h2 id={id} className="export-card__title">
        {CORRECTION_TEXT.title}
      </h2>
      <TextList title={CORRECTION_TEXT.changed} texts={changed} />
      <TextList title={CORRECTION_TEXT.given} lead={CORRECTION_TEXT.givenLead} texts={given.map(({ sectionId, name, options }) => `"${texts.get(name) ?? ""}": ${options.join(", ")}.${from(sectionId)}`)} />
      {open.length === 0 ? (
        <p className="compare__note">{unchecked.length === 0 ? CORRECTION_TEXT.clean : CORRECTION_TEXT.cleanInPart}</p>
      ) : (
        <>
          <h3 className="export-card__label">{CORRECTION_TEXT.open}</h3>
          <p className="compare__note">{CORRECTION_TEXT.openLead}</p>
          <ul className="build-limits" aria-label={CORRECTION_TEXT.open}>
            {open.map(({ sectionId, id: faultKey, text, reason, cause }) => (
              <li key={faultKey}>
                {text + from(sectionId)}
                {cause !== null && corrections.next === null && <p className="compare__note">{CORRECTION_TEXT.causes[cause]}</p>}
                {cause !== null && reason !== null && <p className="compare__note">{CORRECTION_TEXT.oldReason}</p>}
                {reason !== null && <AssistSays text={withoutNames(reason, texts, true)} />}
                <SpecWords target={{ sectionId, about: [faultKey.slice(faultKey.indexOf(":") + 1)] }} of={text} />
                {emptyLists.has(faultKey) && <OptionsForm fault={emptyLists.get(faultKey)!} place={places.get(emptyLists.get(faultKey)!.name)} off={off} texts={texts} onAdd={onAddOptions} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {canCorrectAgain && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={off} onClick={onCorrectAgain}>
            {CORRECTION_TEXT.again}
          </button>
        </div>
      )}
      <TextList title={CORRECTION_TEXT.unchecked} lead={CORRECTION_TEXT.uncheckedLead} texts={unchecked} />
      {canReadAgain && (
        <div className="export-row">
          <button type="button" className="small-button" disabled={off} onClick={onReadAgain}>
            {CORRECTION_TEXT.readAgain}
          </button>
        </div>
      )}
      {refusedQuestions.length + refusedParts > 0 && <p className="compare__note">{CORRECTION_TEXT.refused(refusedQuestions.length, refusedParts)}</p>}
      <TextList title={CORRECTION_TEXT.refusedList} texts={refusedQuestions} />
      <TextList title={CORRECTION_TEXT.textLeft} lead={CORRECTION_TEXT.textLeftLead} texts={textLeft} />
      <TextList title={CORRECTION_TEXT.unsure} lead={CORRECTION_TEXT.unsureLead} texts={unsure} />
      <TextList title={CORRECTION_TEXT.notMoved} lead={CORRECTION_TEXT.notMovedLead} texts={[...notMovedTexts(notMoved.filter((one) => !one.isPolicyCover), from), ...stayedTexts(stayed.filter((one) => !one.isPolicyCover && !one.isToCompare))]} />
      <TextList title={CORRECTION_TEXT.notUsed} texts={notUsed} />
      {decide.length + parts.counts.compare > 0 && <h3 className="export-card__label" tabIndex={-1} data-to-decide="">{CORRECTION_TEXT.notChecked(parts.counts.decide, parts.counts.compare)}</h3>}
      {decide.length > 0 && (
        <>
          <p className="compare__note">{CORRECTION_TEXT.decideLead}</p>
          <ul className="build-limits" aria-label={CORRECTION_TEXT.decide}>
            {decide.map((line, index) => (
              <LineItem key={index} line={line} />
            ))}
          </ul>
        </>
      )}
      {parts.counts.compare > 0 && (
        <Disclosure label={CORRECTION_TEXT.compareLabel(parts.counts.compare)} of={CORRECTION_TEXT.title}>
          {() => (
            <>
              {parts.compare.length > 0 && <p className="compare__note">{CORRECTION_TEXT.compareLead}</p>}
              {parts.compare.length > 0 && <CompareRows rows={parts.compare} titleOf={titleOf} />}
              {parts.besideTable.map(({ sectionId, tableText, questions }) => (
                <div key={sectionId}>
                  <p className="compare__note">{stayedText(tableText, questions) + from(sectionId)}</p>
                  <SpecWords target={{ sectionId, about: questions }} of={ofAll(questions)} />
                </div>
              ))}
              {parts.unclearGiven.map((row) => (
                <div key={`${row.sectionId} ${row.words.join(" ")}`}>
                  <p className="compare__note">{`The specification gives the text, so Assist did not change it. ${unclearText(row)}${from(row.sectionId)}`}</p>
                  <SpecWords target={{ sectionId: row.sectionId, about: row.questions }} of={ofAll(row.questions)} />
                </div>
              ))}
              {parts.policyCovers.length > 0 && <p className="compare__note">{CORRECTION_TEXT.policyCovers(coverNames(parts.policyCovers))}</p>}
              {parts.policyCovers.length > 0 && <SpecWords target={{ about: parts.policyCovers.map(({ text }) => text) }} of={ofAll(parts.policyCovers.map(({ text }) => text))} />}
            </>
          )}
        </Disclosure>
      )}
      {parts.kept.length > 0 && (
        <Disclosure label={CORRECTION_TEXT.keptLabel(parts.kept.reduce((sum, one) => sum + one.questions.length, 0))} of={CORRECTION_TEXT.title}>
          {() => (
            <ul className="build-limits">
              {parts.kept.map(({ text, questions }) => (
                <LineItem key={text} line={lineOf(`${quoted(questions)}: ${text}`, undefined, questions, ofAll(questions))} />
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {parts.notUsedClosed.length > 0 && (
        <Disclosure label={CORRECTION_TEXT.notUsedLabel(parts.notUsedClosed.length)} of={CORRECTION_TEXT.title}>
          {() => (
            <ul className="build-limits">
              {parts.notUsedClosed.map((row) => (
                <LineItem key={`${row.part} ${row.text}`} line={notUsedLine(row)} />
              ))}
            </ul>
          )}
        </Disclosure>
      )}
      {(["type", "required"] as const).map((what) => {
        const lists = parts.notSaid.filter((one) => one.what === what);
        const count = lists.reduce((sum, one) => sum + one.questions.length, 0);
        return (
          count > 0 && (
            <div key={what}>
              <p className="compare__note">{CORRECTION_TEXT.notSaid[what](count)}</p>
              <Disclosure label={CORRECTION_TEXT.notSaidLabel[what](count)} of={CORRECTION_TEXT.title}>
                {() => (
                  <ul className="build-limits">
                    {lists.map(({ sectionId, questions }) => (
                      <LineItem key={sectionId} line={lineOf(`Section "${titleOf(sectionId)}": ${questions.map(notSaidText).join(", ")}.`, sectionId, questions.map(({ text }) => text), `the questions of ${titleOf(sectionId)}`)} />
                    ))}
                  </ul>
                )}
              </Disclosure>
            </div>
          )
        );
      })}
    </section>
  );
}

const columnsText = (columns: readonly string[]) => (columns.length === 0 ? "" : ` ${CORRECTION_TEXT.sameColumns(quoted(columns))}`);
const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
const decideLine = (line: string, words: readonly string[], sentences: readonly string[]) => (line.trim() === "" ? "The specification gives no clear words." : sentences.includes(line) ? ended(CORRECTION_TEXT.askedSentence([line])) : words.includes(line) ? `The specification says: "${line.trim()}".` : ended(line));
const decideText = ({ text, lines, shows, columns, words = [], sentences = [] }: DecideRow) => `"${text}": ${lines.map((line) => decideLine(line, words, sentences)).join(" ")}${shows === null ? "" : ` ${CORRECTION_TEXT.decideShows(shows)}`}${columnsText(columns)}`;

const notSaidText = ({ text, unused }: { text: string; unused: string | null }) => (unused === null ? `"${text}"` : `"${text}" (Assist did not use these words for it: "${unused}")`);

// The questions to compare, with one list for each section.
function CompareRows({ rows, titleOf }: { rows: readonly CompareRow[]; titleOf: (sectionId: string) => string }) {
  return [...new Set(rows.map(({ sectionId }) => sectionId))].map((sectionId) => (
    <div key={sectionId}>
      <p className="export-card__label">{titleOf(sectionId)}</p>
      <ul className="build-limits" aria-label={`Parts to compare of "${titleOf(sectionId)}"`}>
        {rows
          .filter((row) => row.sectionId === sectionId)
          .map(({ name, text, asked, sentences = [], shows, columns }) => (
            <li key={name}>
              {`"${text}"`}
              {asked.some((one) => !sentences.includes(one)) && <p className="compare__note">{CORRECTION_TEXT.asked(asked.filter((one) => !sentences.includes(one)))}</p>}
              {sentences.length > 0 && <p className="compare__note">{CORRECTION_TEXT.askedSentence(sentences)}</p>}
              <p className="compare__note">{CORRECTION_TEXT.built(shows)}</p>
              {columns.length > 0 && <p className="compare__note">{CORRECTION_TEXT.sameColumns(quoted(columns))}</p>}
              <SpecWords target={{ sectionId, about: [name], quotes: asked }} of={text} />
            </li>
          ))}
      </ul>
    </div>
  ));
}

// Where each list is, for the lists with the same text: the page or the table, and a number when these are also the same.
function listPlaces(lists: readonly { name: string; text: string }[], set: QuestionSet): Map<string, string> {
  const placeOf = (name: string) => {
    for (const { pageTitle, questions } of set.questionPages) {
      for (const { formName, text, columns } of questions) {
        if (formName === name) return ` on the page "${pageTitle ?? ""}"`;
        if (columns.some((column) => `${formName ?? ""}_${column.formName ?? ""}` === name)) return ` in the table "${text ?? ""}"`;
      }
    }
    return "";
  };
  const all = lists.map(({ name, text }) => ({ name, text, place: placeOf(name) }));
  return new Map(
    all.flatMap(({ name, text, place }) => {
      const same = all.filter((one) => one.text === text);
      if (same.length === 1) return [];
      const here = same.filter((one) => one.place === place);
      return [[name, here.length === 1 ? place : `${place} (${here.findIndex((one) => one.name === name) + 1} of ${here.length})`] as const];
    }),
  );
}

// The options of a list that has none. The text stays when it has a problem.
function OptionsForm({ fault: { name, text }, place = "", off, texts, onAdd }: { fault: { name: string; text: string }; place: string | undefined; off: boolean; texts: ReadonlyMap<string, string>; onAdd: AddOptions }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string>();
  function submit(event: FormEvent) {
    event.preventDefault();
    const read = readOptions(value);
    const notKept = read.ok ? onAdd(name, text, read.options) : null;
    if (read.ok && notKept === null) return;
    setProblem(read.ok ? notUsedTexts(notKept, [], texts).join(" ") : CORRECTION_TEXT.optionProblem(read.problem));
    field.current?.focus();
  }
  return (
    <form className="options-form" onSubmit={submit}>
      <label className="field__label" htmlFor={id}>
        {CORRECTION_TEXT.optionsLabel(text, place)}
      </label>
      <textarea
        id={id}
        ref={field}
        className="feedback__comment"
        data-problem=""
        rows={4}
        disabled={off}
        aria-invalid={problem !== undefined || undefined}
        aria-describedby={problem === undefined ? undefined : `${id}-error`}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setProblem(undefined);
        }}
      />
      {problem !== undefined && (
        <span id={`${id}-error`} className="error" role="alert">
          {problem}
        </span>
      )}
      <button type="submit" className="small-button" disabled={off} aria-label={`${CORRECTION_TEXT.addOptions}: ${text}${place}`}>
        {CORRECTION_TEXT.addOptions}
      </button>
    </form>
  );
}

// A line of a list, with the way to its words in the specification. of names the line for a screen reader.
export type Line = { text: string; words: WordsTarget; of: string };

export function LineItem({ line }: { line: string | Line }) {
  if (typeof line === "string") return <li>{line}</li>;
  return (
    <li>
      {line.text}
      <SpecWords target={line.words} of={line.of} />
    </li>
  );
}

export function TextList({ title, lead, texts }: { title: string; lead?: string; texts: readonly (string | Line)[] }) {
  if (texts.length === 0) return null;
  return (
    <>
      <h3 className="export-card__label">{title}</h3>
      {lead !== undefined && <p className="compare__note">{lead}</p>}
      <ul className="build-limits" aria-label={title}>
        {texts.map((line, index) => (
          <LineItem key={index} line={line} />
        ))}
      </ul>
    </>
  );
}
