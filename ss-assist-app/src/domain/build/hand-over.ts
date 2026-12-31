import { isDigitsName, schemeNameFault, startsWithBracket } from "../bundle/scheme-name";
import type { BuiltFileKind } from "../bundle/types";
import type { Question, QuestionSet, TableCharge } from "../question-set/types";
import type { ActurisBuild } from "./acturis-build";
import type { ImportReason } from "./acturis-result";
import type { BuiltParts } from "./built-parts";
import { FIXED_PAGE_TITLES, type FixedPagesRecord } from "./fixed-pages";
import { lookupAnswers } from "./lookups";
import type { LoadedReference } from "./reference-bundle";
import type { ActurisSource } from "./units";

// The one answer to "can the build go to the import or to a file" (slice 11 Task 15), with each reason. Both actions use it.
//
// The same reasons block the download. The import panel loads the zip later, and it has no coverage of the workbook and
// no choices. So a zip of a build with a fault would pass each check that the import can make.
//
// These block:
// - A build that stopped. The view then shows the build before the last change.
// - A reference bundle that Assist still reads. The build has no reference scheme until the read ends.
// - A reference scheme with none of the fixed pages.
// - A real condition of a copied page on a question that the new set does not have. SchemeServe reads no answer for it, so
//   the page shows or hides on a wrong answer.
// - Each reason of importState: a failed unit, a name that clashes with the reference scheme, a choice that the build
//   cannot use, and a fail check of slice 1.
// - A reference of a copied page that worked in the reference scheme and does not work in the new one. SchemeServe
//   accepts the save, and then a calculation or a trigger is wrong with no error.
// - Each reason of the rules of a specification build: an open decision, a part with no result yet, or a warning with no
//   place (rules/hand-over-rules.ts).
// - A lookup of the reference scheme with the name of a built lookup. The import finds a lookup by its name.
// - A scheme name that SchemeServe refuses, or that the import cannot look up.
// These are notes:
// - Each problem of the fixed pages. The copied pages then act as they do in the reference scheme, or a page is not there.
//   The person sees which one, and can add or change a page in SchemeServe.
// - A reference that did not work in the reference scheme. The copy changes nothing.
// - A real condition of a copied page on a built question of the same name. Code cannot tell if the meaning is the same.
// - Two pages with the same title. Core permits them.
// - A build with no reference scheme. Core saves such a set (NO_REFERENCE in acturis-result.ts).
// - A lookup. The question works, but SchemeServe refuses a quote in some cases.
//
// A specification build (Task 22) uses the same answer. It copies no fixed page: it starts from the whole set of the
// reference scheme, or from the set of a new scheme. So the notes about the fixed pages do not apply, and the notes say
// where the build started. A build in progress blocks both actions.

export const HAND_OVER_TEXT = {
  stopped: "The last change stopped the build. Set the last change back first.",
  running: "The build is in progress. Wait for its end, or stop it.",
  reading: "Assist is still reading the reference bundle. Wait for the result.",
  notActuris: `The reference scheme has none of these pages: ${FIXED_PAGE_TITLES.join(", ")}. So it is not an Acturis scheme that Assist knows. Choose another reference bundle, or remove this one.`,
  lostTrigger: (page: string, name: string) => `A trigger shows or hides the copied page "${page}" by the answer to "${name}", and the new scheme does not have that question. The page then shows or hides on a wrong answer. Change the trigger in the reference scheme, and export it again.`,
  lostBefore: (page: string, name: string) => `A trigger of the copied page "${page}" tests "${name}", which the reference scheme does not have. The copy does not change this.`,
  sameNameTest: (page: string, name: string) => `A trigger shows or hides the copied page "${page}" by the answer to "${name}". In the new scheme, that is a built question with the same name. Check that the two questions have the same meaning and the same answers.`,
  noName: "Give the new scheme a name.",
  digits: "The import cannot look up a scheme name of digits only. Add a letter to the name.",
  bracket: 'The import cannot look up a scheme name that starts with "[". Change the start of the name.',
  dangling: (page: string, name: string) => `The copied page "${page}" uses "${name}", which the build does not copy. The page then gives a different result. Change the reference scheme, and export it again.`,
  sameLookup: (name: string) => `The reference scheme has a lookup with the name of the built lookup "${name}". Choose "Text" for its questions, or build with no reference scheme.`,
  brokenBefore: (page: string, name: string) => `The copied page "${page}" uses "${name}", which the reference scheme does not have. The copy does not change this.`,
  sameTitle: (title: string) => `A built page and a copied page both have the title "${title}". SchemeServe permits this.`,
  insurerCut: (names: readonly string[]) => `The export of the reference scheme holds only these insurers: ${names.join(", ")}. The new scheme gets no other insurer from it.`,
  noFixedPages: `No reference scheme is loaded, so the new scheme does not get these pages: ${FIXED_PAGE_TITLES.join(", ")}. SchemeServe adds "Cover Details" itself.`,
  noSchemeRecord: "Without a reference scheme, the bundle has no category, no insurer, and no scheme setting. The import asks for the category. Add the insurers in the import proposal.",
  newSchemeBase: 'No reference scheme is loaded, so the build started from the question set that SchemeServe gives a new scheme. The new scheme keeps its pages: "Client Details", "General Questions", "Cover Details", "Additional Notes", and "Endorsements".',
  referenceBase: (name: string) => `The build started from the whole question set of the reference scheme "${name}". The new scheme gets each page, question, trigger, and risk group of its bundle.`,
  notCopied: "The build copies no rule, endorsement, document, or rating of the reference scheme. Add them in SchemeServe after the import.",
  chargeCover: (names: readonly string[]) => `SchemeServe starts ${names.length === 1 ? "this charge" : "these charges"} with a cover of 0: ${names.join(", ")}. No column of the table gives the cover. The build copies no rating, so the new scheme needs its own rating.`,
  notInBase: (pages: readonly string[]) => `The bundle of the reference scheme does not hold these pages, so the new scheme does not get them. ${pages.join(" ")}`,
  lostParts: (count: number, sections: number) => `Assist did not use ${count === 1 ? "1 part of the reply" : `${count} parts of the replies`} of the model for ${sections === 1 ? "1 section" : `${sections} sections`}. The build does not have ${count === 1 ? "it" : "them"}. The list "What to check" names ${sections === 1 ? "the section" : "the sections"}.`,
  questionsOnly: "Assist built pages, questions, options, tables, and the conditions that show or hide a question only. It built no rule, rating, risk group, endorsement, or document from the specification.",
  lookupLead: (count: number) => `This build has ${count === 1 ? "1 lookup" : `${count} lookups`}. SchemeServe refuses a quote in these cases, also when the question is not required:`,
  lookupEmpty: "A visible question or column on a lookup has no answer. Each unused column of a numbered part is an empty answer. A MultiPage with no row fails too.",
  lookupOther: "The answer is not in the lookup.",
  lookupSlash: (count: number) => `The answer has the character "/". ${count.toLocaleString("en-GB")} of the answers in these lookups ${count === 1 ? "has" : "have"} it.`,
  lookupWay: 'To prevent this, choose "Text" for "Long lists" in the choices.',
} as const;

export type HandOver = {
  canGo: boolean;
  // Each reason that blocks the import and the download.
  reasons: string[];
  // The reason that is about the scheme name. It is also in reasons.
  nameProblem?: string;
  notes: string[];
  // Set when the build has a lookup.
  lookupWarning?: { lead: string; cases: string[] };
};

// The parts of a build that the hand-over needs. An Acturis build and a specification build both have them. bundleParts has the
// rules and the endorsements, and each later part (built-parts.ts).
export type HandOverBuild = { set: QuestionSet; lookups: ActurisBuild["lookups"]; fixedPages?: FixedPagesRecord; bundleParts?: BuiltParts };
export type HandOverInput = {
  result: { build: HandOverBuild; importState: { reasons: readonly ImportReason[] } };
  stopped: boolean;
  // True while a specification build makes its calls.
  running?: boolean;
  reading?: boolean;
  schemeName: string;
  reference?: LoadedReference;
  fileKind?: BuiltFileKind;
  // The parts of a reply that a specification build does not have, and the count of their sections (skippedParts in spec-rerun.ts).
  lost?: { count: number; sections: number };
  // The reasons and the notes of the rules, from rulesHandOver. Absent when the build has no review of the rules.
  rules?: { reasons: readonly string[]; notes: readonly string[] };
};

export function handOver({ result, stopped, running = false, reading = false, schemeName, reference, fileKind = "acturis", lost, rules }: HandOverInput): HandOver {
  const { build, importState } = result;
  const { fixedPages } = build;
  const nameProblem = nameProblemOf(schemeName);
  const reasons = unique([
    ...(stopped ? [HAND_OVER_TEXT.stopped] : []),
    ...(running ? [HAND_OVER_TEXT.running] : []),
    ...(reading ? [HAND_OVER_TEXT.reading] : []),
    ...(fixedPages?.pages.length === 0 ? [HAND_OVER_TEXT.notActuris] : []),
    ...importState.reasons.map(({ text }) => text),
    ...(rules?.reasons ?? []),
    ...(fixedPages?.dangling ?? []).filter((item) => item.inReference).map((item) => (item.place === "page-trigger-test" ? HAND_OVER_TEXT.lostTrigger : HAND_OVER_TEXT.dangling)(item.pageTitle, item.name)),
    ...sameLookups(build.lookups, reference),
    ...(nameProblem === undefined ? [] : [nameProblem]),
  ]);
  const lookupWarning = lookupWarningOf(build.lookups);
  return {
    canGo: reasons.length === 0,
    reasons,
    ...(nameProblem === undefined ? {} : { nameProblem }),
    notes: unique(fileKind === "specification" ? [...(lost === undefined || lost.count === 0 ? [] : [HAND_OVER_TEXT.lostParts(lost.count, lost.sections)]), ...specificationNotes(reference, rules?.notes)] : fixedPages === undefined ? [HAND_OVER_TEXT.noFixedPages, HAND_OVER_TEXT.noSchemeRecord] : fixedPageNotes(fixedPages, reference)),
    ...(lookupWarning === undefined ? {} : { lookupWarning }),
  };
}

function nameProblemOf(name: string): string | undefined {
  return schemeNameFault(name) ?? (isDigitsName(name) ? HAND_OVER_TEXT.digits : startsWithBracket(name) ? HAND_OVER_TEXT.bracket : undefined);
}

function specificationNotes(reference: LoadedReference | undefined, rules: readonly string[] = [HAND_OVER_TEXT.questionsOnly]): string[] {
  const base = reference === undefined ? [HAND_OVER_TEXT.newSchemeBase, HAND_OVER_TEXT.noSchemeRecord] : [HAND_OVER_TEXT.referenceBase(reference.source.schemeName), ...referenceNotes(reference), ...insurerCutNotes(reference)];
  return [...base, ...rules];
}

// A charge names the column of its question that gives its cover. The quote looks for that column with no regard to case,
// and starts the charge with a cover of 0 when there is none (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1813-1836).
// Core itself writes "setInRatingFile" for a charge with no such column (SchemeServe.QuestionSetsApi/Models/
// SchemeServeObjects/TemplateParser.cs:529). Core does not show here what changes the cover later.
function startsAtZero({ columns }: Question, { coverSourceColumnName: source }: TableCharge): boolean {
  return !source || !columns.some(({ formName }) => formName?.toLowerCase() === source.toLowerCase());
}

function referenceNotes(reference: LoadedReference): string[] {
  const questions = reference.set.questionPages.flatMap((page) => page.questions);
  const names = questions.flatMap((question) => question.charges.filter((charge) => startsAtZero(question, charge))).map(({ name, formName }) => name || (formName ?? ""));
  const pages = notInBase(reference);
  return [HAND_OVER_TEXT.notCopied, ...(names.length === 0 ? [] : [HAND_OVER_TEXT.chargeCover(unique(names))]), ...(pages.length === 0 ? [] : [HAND_OVER_TEXT.notInBase(pages)])];
}

// Each page of the reference scheme that its bundle does not hold, with the reason of the export. sourceId is the position
// of the page in the scheme, from 0.
export function notInBase({ unmoved }: LoadedReference): string[] {
  const pages = unmoved.filter(({ kind, item }) => kind === "page" && item === undefined);
  return pages.map(({ sourceId, name, reason }) => `Page ${Number(sourceId) + 1} of the reference scheme${name === undefined ? "" : `, with the page id "${name}"`}: ${reason}`);
}

function insurerCutNotes(reference: LoadedReference | undefined): string[] {
  const cut = reference?.insurerCut ?? [];
  return cut.length === 0 ? [] : [HAND_OVER_TEXT.insurerCut(cut)];
}

function fixedPageNotes({ problems, dangling, sameNameTests, sameTitles }: FixedPagesRecord, reference: LoadedReference | undefined): string[] {
  return [
    ...problems.map(({ message }) => message),
    ...dangling.filter((item) => !item.inReference).map((item) => (item.place === "page-trigger-test" ? HAND_OVER_TEXT.lostBefore : HAND_OVER_TEXT.brokenBefore)(item.pageTitle, item.name)),
    ...sameNameTests.map((item) => HAND_OVER_TEXT.sameNameTest(item.pageTitle, item.name)),
    ...sameTitles.map(({ title }) => HAND_OVER_TEXT.sameTitle(title)),
    ...insurerCutNotes(reference),
  ];
}

type Lookups = HandOverBuild["lookups"];

function sameLookups(lookups: Lookups, reference: LoadedReference | undefined): string[] {
  const key = (name: string) => name.trim().toLowerCase();
  const copied = new Set((reference?.lookups ?? []).map(({ body }) => key((body as { displayName: string }).displayName)));
  return lookups.filter(({ name }) => copied.has(key(name))).map(({ name }) => HAND_OVER_TEXT.sameLookup(name));
}

// The limits of power-list-lookup in docs/acturis-conventions.md.
function lookupWarningOf(lookups: Lookups): HandOver["lookupWarning"] {
  if (lookups.length === 0) return undefined;
  const slashes = lookups.reduce((sum, lookup) => sum + [...lookupAnswers(lookup).values()].filter((answer) => answer.includes("/")).length, 0);
  return { lead: HAND_OVER_TEXT.lookupLead(lookups.length), cases: [HAND_OVER_TEXT.lookupEmpty, HAND_OVER_TEXT.lookupOther, ...(slashes === 0 ? [] : [HAND_OVER_TEXT.lookupSlash(slashes)])] };
}

function unique(texts: readonly string[]): string[] {
  return [...new Set(texts)];
}

// The name that the workbook gives: the product of the cover, the policy type, or the top part. It can be too long for
// SchemeServe. The view then shows the reason, and the person shortens it.
export function suggestedSchemeName({ cover, units }: ActurisSource): string {
  const found = [cover.productTarget, cover.policyType, units[0]?.partPath[0]].find((name) => (name ?? "").trim() !== "");
  return (found ?? "").trim();
}

// The name that a specification gives: its first "#" heading, or the file name with no extension. The convert route starts
// the text of a DOCX with a heading of its own, so only a text file gives its heading.
export function suggestedSpecName({ file, kind, text }: { file: string; kind: string; text: string }): string {
  const first = kind === "text" ? (text.split(/\r?\n/).find((line) => line.trim() !== "") ?? "") : "";
  const heading = /^#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(first)?.[1]?.replace(/\s+/g, " ").trim();
  return heading || file.replace(/\.[^.]+$/, "").trim();
}
