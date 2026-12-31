// The E1 prompt: the messages for one case.
// The messages come from src/worker/prompts/one-change.ts with the curated context of the E1 set
// (src/domain/change/context.ts), as the scheme-edit act task builds them. So E1 measures the prompt that the act
// route sends.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies. The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one change, and the rules. It is the same for each case.
// 2. The user message: the curated pages of the E1 set, then its risk groups with the names of their insurers, then
//    the names of the E1 insurers, then the names of the E1 account insurers, which are the same for each case, then
//    the shortlist of the data lookups for the
//    request, then the request. The shortlist comes from shortlistLookups
//    (docs/specs/done/slice-2-scheme-edit.md, "Lookup questions (decided)", point 2).
// The prompt is the same for each output method, so all five configurations have one prompt hash.

import { contextInsurance, contextLookups, curatedContext, type PreviousProposal } from "../src/domain/change/context";
import type { InsurerList } from "../src/domain/change/insurers";
import { modelRequest, readSystemIdList } from "../src/domain/change/system-id-list";
import type { DataLookup } from "../src/domain/change/lookups";
import type { QuestionSet } from "../src/domain/question-set/types";
import type { ChatMessage, ReasoningEffort } from "../src/worker/model";
import { BUILD_READING_EFFORT } from "../src/worker/routes/act";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeFixedPart, oneChangeMessages } from "../src/worker/prompts/one-change";
import type { RulesRequestContext } from "../src/domain/rules/request-context";
import { RULES_REQUEST_OUTPUT_NAME, rulesRequestFixedPart, rulesRequestMessages } from "../src/worker/prompts/rules-request";
import type { CaseRequestModelContext } from "../src/domain/case/case-request-context";
import type { DecisionRequest } from "../src/worker/decision";
import { CASE_REQUEST_OUTPUT_NAME, caseRequestFixedPart, caseRequestMessages } from "../src/worker/prompts/case-request";
import { caseStatusDecision } from "../src/worker/prompts/case-status";
import type { E6Case, E6Context } from "./e6/score";
import type { MappingContext } from "../src/domain/ingest/mapping-context";
import type { ClefModel } from "../src/worker/decision";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionFixedPart, mapSubmissionMessages } from "../src/worker/prompts/map-submission";
import { EXTRACT_FACTS_OUTPUT_NAME, extractFactsFixedPart, extractFactsMessages } from "../src/worker/prompts/extract-facts";
import type { Fact } from "../src/domain/ingest/facts";
import { unitSchema } from "../src/domain/ingest/mapping-schema";
import type { SpecSection } from "../src/domain/build/spec-sections";
import { buildCorrectRequest } from "../src/worker/prompts/build-correct";
import { specChecklist } from "../src/domain/build/spec-checklist";
import { coverRowOf } from "../src/domain/build/spec-cover-places";
import { referencesOf } from "../src/domain/build/spec-references";
import { DIVISION_VERSION } from "../src/domain/build/spec-divide";
import { startOnly } from "../src/domain/build/spec-sections";
import { buildChecklistRequest } from "../src/worker/prompts/build-checklist";
import { buildSectionsRequest } from "../src/worker/prompts/build-sections";
import { buildSuggestRequest } from "../src/worker/prompts/build-suggest";
import type { SuggestInput } from "../src/domain/build/spec-suggest";
import { buildPageRequest } from "../src/worker/prompts/build-page";
import { buildPlanRequest } from "../src/worker/prompts/build-plan";
import { startMatch } from "../src/domain/build/rules/match";
import { buildRulesRequest } from "../src/worker/prompts/build-rules";
import { startRead } from "../src/domain/build/ratings/read";
import { buildOppositesRequest } from "../src/worker/prompts/build-opposites";
import { buildRatingsRequest } from "../src/worker/prompts/build-ratings";
import { GATE_INSTRUCTIONS, MISFIT_INSTRUCTIONS, chooseOptionDecision, type ChooseOptionInput } from "../src/worker/prompts/choose-option";

// The name of the tool for the tools method, and of the schema for the response_format method.
export const E1_OUTPUT_NAME = ONE_CHANGE_OUTPUT_NAME;

// The fixed part of the prompt: the system message.
export const fixedPart = oneChangeFixedPart;

// The curated pages of the set as JSON text. The pages do not depend on the request.
function pagesText(set: QuestionSet): string {
  return JSON.stringify(curatedContext(set, [], "").pages);
}

// The messages for one request. lookups is the full loaded list. Only its shortlist for the request goes to the model.
// insurers is the E1 insurer list of the scheme (e1/insurers.json), and accountInsurers the E1 insurer list of the
// account (e1/account-insurers.json). previous is the record of the previous proposal of a follow-up case (slice 2a
// Task 9), as the act route sends it. The list reader reads the request first, as the browser does (slice 15 Task 5).
// A mixed request then sends its other words, with the item changes. Each other request goes whole.
export function e1Messages(
  set: QuestionSet,
  lookups: readonly DataLookup[],
  request: string,
  insurers: InsurerList,
  accountInsurers: InsurerList,
  previous?: PreviousProposal,
  answered?: string,
): ChatMessage[] {
  const sent = modelRequest(request, readSystemIdList(request, set));
  // As in useSchemeEdit.ts, the shortlist also takes the words of the question that the person answered.
  const words = answered === undefined ? sent.request : `${sent.request}\n${answered}`;
  return oneChangeMessages(curatedContext(set, lookups, words, insurers, accountInsurers), sent.request, previous, sent.listChanges, answered);
}

// The SHA-256, as hex, of the fixed part (which holds the schema), the curated pages, the risk groups and the insurer
// names of the scheme and of the account, and the full list of lookups. The shortlist of each request comes from that list, so a change to the list
// changes the hash. A run records it, so that two runs with different prompts are never compared as one.
export async function e1PromptHash(set: QuestionSet, lookups: readonly DataLookup[], insurers: InsurerList, accountInsurers: InsurerList): Promise<string> {
  const insurance = JSON.stringify(contextInsurance(set, insurers, accountInsurers));
  const bytes = new TextEncoder().encode(`${fixedPart()}\n${pagesText(set)}\n${insurance}\n${JSON.stringify(contextLookups(lookups))}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The E5 prompt: the messages for one case.
// The messages come from src/worker/prompts/rules-request.ts with the worker part of eval/e5/context.json, as the
// rules-request act task builds them. The browser part of the fixture never goes to the model.
// The prompt is the same for each output method, so all configurations of one run have one prompt hash.

// The name of the tool for the tools method, and of the schema for the response_format method.
export const E5_OUTPUT_NAME = RULES_REQUEST_OUTPUT_NAME;

// The fixed part of the E5 prompt: the system message.
export const e5FixedPart = rulesRequestFixedPart;

// The messages for one request on the fixture context.
export function e5Messages(context: RulesRequestContext, request: string): ChatMessage[] {
  return rulesRequestMessages(context, request);
}

// The SHA-256, as hex, of the fixed part (which holds the schema) and the worker context.
export async function e5PromptHash(context: RulesRequestContext): Promise<string> {
  const bytes = new TextEncoder().encode(`${e5FixedPart()}\n${JSON.stringify(context)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The E6 prompt: the messages for one case, and the Clef decision for one case.
// The messages come from src/worker/prompts/case-request.ts with the model part of the case context (today, schemeId,
// caseId), as the case-request act task builds them. environment and canWrite never go to the model. Only the scorer's
// check uses them. The Clef decision comes from src/worker/prompts/case-status.ts, as the case-status act task builds it.

// The name of the tool for the tools method, and of the schema for the response_format method.
export const E6_OUTPUT_NAME = CASE_REQUEST_OUTPUT_NAME;

// The fixed part of the E6 prompt: the system message.
export const e6FixedPart = caseRequestFixedPart;

// The context that the model sees, from the fixture context of a case.
export function e6ModelContext(context: E6Context): CaseRequestModelContext {
  return { today: context.today, schemeId: context.schemeId, caseId: context.caseId };
}

// The GLM 5.3 messages for one case.
export function e6Messages(c: Pick<E6Case, "request" | "context">): ChatMessage[] {
  return caseRequestMessages(e6ModelContext(c.context), c.request);
}

// The Clef decision for one case. The state is the request text alone.
export function e6StatusDecision(c: Pick<E6Case, "request">): DecisionRequest {
  return caseStatusDecision(c.request);
}

// The SHA-256, as hex, of the GLM fixed part (which holds the schema) and the fixed part of the Clef decision (the
// instructions and the answers). The context of each case is in cases.json. One hash covers both models, so that the
// GLM lines and the Clef lines of one run share one results file.
export async function e6PromptHash(): Promise<string> {
  const { instructions, answers } = caseStatusDecision("");
  const bytes = new TextEncoder().encode(`${e6FixedPart()}\n${JSON.stringify({ instructions, answers })}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The E3 prompt: the GLM 5.3 messages of one unit of a submission mapping, and the Clef decision of one misfit or gate.
// The messages come from src/worker/prompts/map-submission.ts and the decision from src/worker/prompts/choose-option.ts,
// as the map-submission and choose-option act tasks build them. So E3 measures what the act route sends.
// The runner builds the curated context of each unit from a question set that Nic saves in inputs/, and sends it in
// the body. The eval Worker bundles no question set.

// The name of the schema for the response_format method, and of the tool for the tools method.
export const E3_OUTPUT_NAME = MAP_SUBMISSION_OUTPUT_NAME;

// The name of the schema of the extract call.
export const E3_EXTRACT_OUTPUT_NAME = EXTRACT_FACTS_OUTPUT_NAME;

// The GLM 5.3 messages of the extract call of one case: the submission alone (Nic, 2026-11-27, extract once).
export function e3ExtractMessages(submission: string): ChatMessage[] {
  return extractFactsMessages(submission);
}

// The GLM 5.3 messages for one unit: its curated context, the facts of the extract call with their ids, and the whole
// submission.
export function e3Messages(context: MappingContext, facts: readonly Pick<Fact, "id" | "label" | "value" | "quote">[], submission: string): ChatMessage[] {
  return mapSubmissionMessages(context, facts, submission);
}

// The Clef decision for one item, with Clef or Clef-flash.
export function e3ClefDecision(input: ChooseOptionInput, model: ClefModel): DecisionRequest {
  return chooseOptionDecision(input, model);
}

// The SHA-256, as hex, of the two GLM fixed parts (each holds its schema), the form of the response_format schema of a
// unit call, and the two Clef instructions. The context and the submission of each unit are not in it: the runner reads
// them from the question set file and the submissions. The schema of a unit call lists the fact ids of its unit (Task
// 9h). The hash takes the schema of one sample id, so that a change to that form changes the hash.
export async function e3PromptHash(): Promise<string> {
  const unitForm = JSON.stringify(unitSchema(["fact-1"]));
  const bytes = new TextEncoder().encode(`${extractFactsFixedPart()}\n${mapSubmissionFixedPart()}\n${unitForm}\n${JSON.stringify({ misfit: MISFIT_INSTRUCTIONS, gate: GATE_INSTRUCTIONS })}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The SHA-256, as hex, of the prompt hash and of the inputs of one E3 run: the id, the context, and the submission of
// each unit, and the id and the input of each Clef item. Each line of the run holds it. A changed question set,
// lookups file, or submission gives another hash, so a resume never mixes the lines of two runs.
// A run with an effort also hashes the effort (T9c), so a run at another effort needs a new output folder. A run with no
// effort keeps the hash that it had before T9c.
export async function e3InputHash(
  plan: {
    glm: readonly { id: string; context: MappingContext; submission: string }[];
    clef: readonly { id: string; input: ChooseOptionInput }[];
  },
  effort?: ReasoningEffort,
): Promise<string> {
  const inputs = {
    glm: plan.glm.map((item) => ({ id: item.id, context: item.context, submission: item.submission })),
    clef: plan.clef.map((item) => ({ id: item.id, input: item.input })),
  };
  const effortPart = effort === undefined ? "" : `effort ${effort}\n`;
  const bytes = new TextEncoder().encode(`${await e3PromptHash()}\n${effortPart}${JSON.stringify(inputs)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The E4 prompts: the plan call and the section call of a specification build. The requests come from
// src/worker/prompts/build-plan.ts and build-page.ts, as the build-plan and build-page act tasks build them. The runner
// sends the input of each call in the body, because the input of a section call depends on the sections before it.

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The SHA-256, as hex, of the plan request and of the two forms of the section request and the correction request, for a
// page that exists and for a new page. It covers the fixed parts, the form of the user messages, and the form of the schemas.
export async function e4PromptHash(): Promise<string> {
  const section = { id: "section-1", title: "Title" };
  const plan = buildPlanRequest({ sections: [section], pageTitles: ["Page"] });
  const pages = [{ id: "Page1", title: "Page", questions: ["Name", { table: "Table", type: "MultiPage", columns: ["Column"] }] }];
  const input = { pageTitle: "Page", section: { title: "Title", text: "Text" }, index: { pages, otherNames: ["Other"] } };
  const question = { name: "Name", text: "Text", type: "DropDown", options: ["Yes"] };
  const fix = { faults: [{ id: "fault", question: "Name", text: "Text" }], questions: [{ ...question, conditions: [], controls: [] }], controls: [question] };
  return sha256Hex(JSON.stringify([plan, buildPageRequest({ ...input, pageId: "Page1" }), buildPageRequest({ ...input, pageId: null }), buildPageRequest({ ...input, pageId: "Page1", others: [section] }), ...["Page1", null].map((pageId) => buildCorrectRequest({ ...input, ...fix, pageId }))]));
}

// The SHA-256, as hex, of the request that suggests questions (slice 11 Task 34). It is apart from e4PromptHash, so the
// saved runs of the build stay comparable after a change of this prompt.
const suggestHash = (changes: Pick<SuggestInput, "changes">): Promise<string> => {
  const field = { name: "Name", text: "Text", type: "DropDown", options: ["Yes"], moreOptions: 1 };
  return sha256Hex(JSON.stringify(buildSuggestRequest({ sections: [{ title: "Title", above: ["Above"], text: "Text" }], otherSections: ["Other"], pages: [{ id: "Page1", title: "Page", questions: [{ ...field, columns: [field] }] }], ...changes })));
};
export const e4SuggestPromptHash = (): Promise<string> => suggestHash({});
// The same request with later sentences (spec-changes.ts). It is apart, because only a specification with no heading has such a sentence.
const e4SuggestChangesHash = (): Promise<string> => suggestHash({ changes: ["Change"] });
// What the eval Worker gives for a suggestion call. It covers both forms, so an eval Worker with old code stops the run.
export const e4SuggestWorkerHash = async (): Promise<string> => sha256Hex([await e4SuggestPromptHash(), await e4SuggestChangesHash()].join("\n"));

// The SHA-256, as hex, of the request that finds the sections of a specification with no heading (slice 11 Task 35). It is apart
// from e4PromptHash, because a specification with headings makes no such call.
export async function e4SectionsPromptHash(): Promise<string> {
  return sha256Hex(JSON.stringify([buildSectionsRequest({ text: "Text" }), buildSectionsRequest({ text: "Text", part: { n: 1, of: 2 } })]));
}

// The SHA-256, as hex, of the request that lists the questions in the text of a section (slice 11 Task 35, Part B), and of the correction
// request for such a question. It is apart from e4PromptHash, because a specification with tables of questions makes no such call.
export async function e4ChecklistPromptHash(): Promise<string> {
  const index = { pages: [{ id: "Page1", title: "Page", questions: ["Name"] }], otherNames: [] };
  const fix = buildCorrectRequest({ pageTitle: "Page", pageId: "Page1", section: { title: "Title", text: "Text" }, faults: [{ id: "fault", question: null, text: "Text" }], questions: [], controls: [], index, asked: [{ name: "Name", text: "Text" }] });
  return sha256Hex(JSON.stringify([buildChecklistRequest({ section: { title: "Title", text: "Text" }, known: ["Question"] }), fix]));
}

// The SHA-256, as hex, of each request with general sentences or later changes (slice 11 Task 35, spec-general.ts and spec-changes.ts). It is apart from the hashes above,
// because a specification with headings has no such sentence.
export async function e4GeneralPromptHash(): Promise<string> {
  const section = { title: "Title", text: "Text" };
  const page = { pageTitle: "Page", pageId: "Page1", section, index: { pages: [{ id: "Page1", title: "Page", questions: ["Name"] }], otherNames: [] } };
  const [general, changes] = [["Sentence"], ["Change"]];
  const plan = buildPlanRequest({ sections: [{ id: "section-1", title: "Title" }], pageTitles: ["Page"], general });
  const fix = buildCorrectRequest({ ...page, faults: [{ id: "fault", question: null, text: "Text" }], questions: [], controls: [], general, changes });
  return sha256Hex(JSON.stringify([plan, buildPageRequest({ ...page, general, changes }), buildChecklistRequest({ section, known: [], general }), buildChecklistRequest({ section, known: [], general, changes }), fix]));
}

// The SHA-256, as hex, of each request that only a specification with no heading has: the plan with the questions of the sections, and the
// calls that build and correct a section with its mark. It is apart from the hashes above for the same reason.
export async function e4DividedPromptHash(): Promise<string> {
  const page = { pageTitle: "Page", pageId: "Page1", section: { title: "Title", text: "Text" }, index: { pages: [{ id: "Page1", title: "Page", questions: ["Name"] }], otherNames: [] }, divided: true as const };
  const plan = buildPlanRequest({ sections: [{ id: "section-1", title: "Title", questions: [{ text: "Question", onlyWhen: "Words" }] }, { id: "section-2", title: "Title", asks: true }], pageTitles: ["Page"] });
  const fix = buildCorrectRequest({ ...page, faults: [{ id: "fault", question: null, text: "Text" }], questions: [], controls: [] });
  return sha256Hex(JSON.stringify([plan, buildPageRequest(page), fix]));
}

// The SHA-256, as hex, of the calls that build and correct a section that names another part by number (spec-references.ts). It is apart from the
// hashes above, because most specifications have no such section.
export async function e4ReferencesPromptHash(): Promise<string> {
  const page = { pageTitle: "Page", pageId: "Page1", section: { title: "Title", text: "Text" }, index: { pages: [{ id: "Page1", title: "Page", questions: ["Name"] }], otherNames: [] }, references: [{ title: "Title", text: "Text" }, { title: "Title", text: null }] };
  const fix = buildCorrectRequest({ ...page, faults: [{ id: "fault", question: null, text: "Text" }], questions: [], controls: [] });
  return sha256Hex(JSON.stringify([buildPageRequest(page), fix]));
}

// What the eval Worker gives for a call that plans, builds, or corrects, and for a call that lists questions. They cover each form of the
// request, so an eval Worker with old code stops the run also for a specification with no heading. The lines have e4InputHash.
export const e4BuildWorkerHash = async (): Promise<string> => sha256Hex([await e4PromptHash(), await e4GeneralPromptHash(), await e4DividedPromptHash(), await e4ReferencesPromptHash()].join("\n"));
export const e4ListWorkerHash = async (): Promise<string> => sha256Hex([await e4ChecklistPromptHash(), await e4GeneralPromptHash()].join("\n"));

// The SHA-256, as hex, of the request that matches the units of a specification with the questions (slice 18 Task 6). It covers the
// fixed part, the form of the user message, and the form of the schema.
export async function e4RulesPromptHash(): Promise<string> {
  const unit = { id: "unit-0000000a", sectionTitle: "Title", above: ["Above"], before: "Before", header: ["Header"], text: "Text" };
  const field = { name: "Name", text: "Text", type: "DropDown", options: ["Yes"], moreOptions: 1 };
  const shownWhen = [{ name: "Name", action: "show" as const, anyOf: [[{ question: "Name", test: "is", answer: "Yes" }]] }];
  return sha256Hex(JSON.stringify(buildRulesRequest({ units: [unit, { ...unit, id: "unit-0000000b", earlier: { done: [], wrong: [] } }], pages: [{ id: "Page1", title: "Page", questions: [{ ...field, columns: [field] }] }], shownWhen })));
}

// The hash of the inputs of one run of the rules: the prompt, the sections, the question set, and the effort. A changed size of the groups
// changes the calls too, so the hash has the units of each group.
export async function e4RulesInputHash(sections: readonly SpecSection[], set: QuestionSet, effort: ReasoningEffort): Promise<string> {
  return sha256Hex(`${await e4RulesPromptHash()}\n${JSON.stringify([sections, set, startMatch(sections).groups.map(({ unitIds }) => unitIds)])}\neffort ${effort}`);
}

// The SHA-256, as hex, of the request that compares the rules with the whole specification (slice 18). It covers the fixed part, the form of the
// user message, and the form of the schema.
export async function e4OppositesPromptHash(): Promise<string> {
  return sha256Hex(JSON.stringify(buildOppositesRequest({ rules: [{ id: "rule-1", action: "decline", sections: ["Title"], quotes: ["Text"] }], sections: [{ id: "section-1", title: "Title", text: "Text" }] })));
}

// The SHA-256, as hex, of the request that reads the rate tables (slice 12 Part B Task 19). It covers the fixed part, the form of the user
// message, and the form of the schema.
export async function e4RatingsPromptHash(): Promise<string> {
  const unit = { id: "unit-0000000a", sectionTitle: "Title", above: ["Above"], before: "Before", header: ["Header"], text: "Text" };
  const field = { name: "Name", text: "Text", type: "DropDown", options: ["Yes"], moreOptions: 1 };
  const shownWhen = [{ name: "Name", action: "show" as const, anyOf: [[{ question: "Name", test: "is", answer: "Yes" }]] }];
  const pages = [{ id: "Page1", title: "Page", questions: [{ ...field, columns: [field] }] }];
  return sha256Hex(JSON.stringify([buildRatingsRequest({ units: [unit], pages, shownWhen }), buildRatingsRequest({ units: [unit], pages, shownWhen, earlier: { covers: [], done: ["Label"], wrong: [] } })]));
}

// The hash of the inputs of one run of the ratings: the prompt, the sections, the question set, the units of each group, and the effort.
export async function e4RatingsInputHash(sections: readonly SpecSection[], set: QuestionSet, effort: ReasoningEffort): Promise<string> {
  return sha256Hex(`${await e4RatingsPromptHash()}\n${JSON.stringify([sections, set, startRead(sections).groups.map(({ unitIds }) => unitIds)])}\neffort ${effort}`);
}

// The effort of each kind of call in a run of E4: the calls that find the sections, that list the questions in a text, that suggest
// questions, that plan the pages, that build a section, and that correct one. An absent one sends no effort.
export type E4Efforts = { sections?: ReasoningEffort; list?: ReasoningEffort; suggest?: ReasoningEffort; plan?: ReasoningEffort; page?: ReasoningEffort; correct?: ReasoningEffort };

// The efforts of the product (BUILD_READING_EFFORT). A run of E4 has them when no option sets another one.
export const PRODUCT_EFFORTS: E4Efforts = { sections: BUILD_READING_EFFORT, list: BUILD_READING_EFFORT, suggest: BUILD_READING_EFFORT };

// The hash of the suggestion calls of one build: the specification and the questions of the finished build. Each line is only
// for that build. The case id of a line names its part.
export async function e4SuggestInputHash({ sections, pages, changes = [] }: Pick<SuggestInput, "sections" | "pages" | "changes">, effort?: ReasoningEffort): Promise<string> {
  return sha256Hex(`${await e4SuggestPromptHash()}\n${JSON.stringify({ sections, pages })}${changes.length === 0 ? "" : `\n${await e4SuggestChangesHash()}\n${JSON.stringify(changes)}`}${effort === undefined ? "" : `\neffort ${effort}`}`);
}

// The SHA-256, as hex, of the prompt hash, the sections of the specification, and the base set. Each line of a run holds
// it, so a resume never mixes the lines of two specifications. The expected set is not in it, because no call uses it.
// The sections are those of the headings. A specification with no heading also adds the prompt that finds its sections, and the version of the cut.
// One with a section that names another part by number adds the form of that text.
// One with a table that gives the place of the cover of a section adds the form of a general sentence.
// One with no table of questions adds the prompt that reads the questions in its text.
// The effort of the suggestions is not in it, because those lines have a hash of their own. The effort of the sections
// call is only in the hash of a specification with no heading, because no other one has the call.
export async function e4InputHash(input: { sections: readonly SpecSection[]; base: QuestionSet }, { sections, list, plan, page, correct }: E4Efforts = {}): Promise<string> {
  const isDivided = startOnly(input.sections.map(({ text }) => text).join(""), input.sections);
  const hasNoTable = specChecklist(input.sections).sections.every(({ items }) => items.length === 0);
  const hasReferences = input.sections.some((section) => referencesOf(input.sections, section).references !== undefined);
  const hasCoverRows = input.sections.some((section) => coverRowOf(input.sections, section).general !== undefined);
  const own = { sections: isDivided ? sections : undefined, list, plan, page, correct };
  const efforts = Object.entries(own).map(([kind, effort]) => (effort === undefined ? "" : `\neffort ${kind} ${effort}`)).join("");
  return sha256Hex(`${await e4PromptHash()}\n${JSON.stringify([input.sections, input.base])}${isDivided ? `\n${await e4SectionsPromptHash()}\n${await e4GeneralPromptHash()}\n${await e4DividedPromptHash()}\n${DIVISION_VERSION}` : ""}${hasNoTable ? `\n${await e4ChecklistPromptHash()}` : ""}${hasReferences ? `\n${await e4ReferencesPromptHash()}` : ""}${hasCoverRows ? `\ncover rows ${await e4GeneralPromptHash()}` : ""}${efforts}`);
}
