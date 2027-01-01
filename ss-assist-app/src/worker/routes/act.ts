// POST /apps/assist/api/act. The Act stage of the loop. The body names the task:
// - task "scheme-edit": the route calls the model once for an ordered list of changes to a question set, and returns
//   the parsed changes. It does not apply them. The browser applies each change, runs the checks, and builds one
//   proposal for each change, in order (docs/specs/done/slice-2-scheme-edit-plan.md, Task 23).
//   Spec: docs/specs/done/slice-2-scheme-edit.md, "worker" and "Contracts".
//   A request that is not a scheme edit, such as "Add a submission", gives one item with the op "not-scheme-edit" and a
//   reason from a closed list (slice 5 Task T3b). The browser makes no proposal from it. The body can hold the record
//   of the previous proposal on the same scheme, with names only (slice 2a Task 9).
// - task "rules-request": the route calls the model once for one view action on the rules view, and returns the parsed
//   ViewRequest. The body holds the request text and the curated context only: no rule body, case, or answer.
//   Spec: docs/specs/done/slice-3-rules-view.md, "Requests in words" and "worker".
// - task "case-request": the route calls GLM 5.3 once for one case action, and returns the parsed CaseRequest. The body
//   holds the request text and the curated context only: today, the open scheme id, and the open case id. No answer,
//   no record list, and no client name from a search result.
// - task "case-status": the route calls Clef once to pick one of the 10 target statuses from the request text alone,
//   and returns the label with the probability of each label.
//   Spec: docs/specs/done/slice-4-case-status.md, "Requests in words" and "worker".
// - task "extract-facts": the route calls GLM 5.3 once with the submission alone, and returns the facts with the ids
//   that code gives. Code drops a fact whose quote is not in the submission, and reports its place (Nic, 2026-11-27,
//   extract once).
// - task "map-submission": the route calls GLM 5.3 once for the dispositions of one unit of a submission mapping. The
//   body holds the whole submission, the facts of the extract-facts task with their ids, and the curated context of the
//   unit. The route drops a disposition that names a fact id that code did not give, and reports its place. The browser
//   slices the context into units (src/domain/ingest/units.ts), posts at most UNIT_PARALLEL_LIMIT units at one time,
//   and joins them with joinUnits. The route does not run checkMapping, because the set is not in its context.
//   Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, A5, A6, "Small mapping units", and "worker".
// - task "choose-option": the route calls Clef once to propose one option for a value that fits no option, or the
//   answer of one gate, and returns the list's own option with its probability. The body holds one fact value and one
//   option list, or one gate with its evidence. The browser applies the threshold (resolve.ts). Spec: A4.
// - task "read-page": the route calls the vision model once for the text of one PDF page that code could not read
//   (slice 5 Task 18c, Nic's decisions of 2026-11-28). The body holds the image of the page as a PNG or JPEG data URI,
//   and the option words of its text layer. The browser checks the reply against the option words
//   (src/domain/ingest/page-vision.ts). The task is part of the act route, because it is one model call with a JSON
//   body: it uses the same origin check, body limit, error statuses, and model adapter as the other tasks.
// - task "build-plan": the route calls GLM 5.3 once, at its default effort, for the plan of a specification build (slice
//   11 Task 20). The body holds the section ids and titles of the specification and the page titles of the reference
//   set only, never the text of a section. Code checks that each section is in exactly one page or in notUsed with a
//   reason (src/domain/build/spec-plan.ts). A plan that fails the check goes back as null with its problems.
//   Spec: docs/specs/doing/slice-11-build-from-specification.md, "The model build".
// - task "build-page": the route calls GLM 5.3 once, at its default effort, for the operations of one section of a
//   page of a specification build (slice 11 Tasks 21 and 28). The body holds the name index of the set so far, the title
//   and the id of the page, and the text of the section only. Code reads each operation with the slice 2 readers
//   (src/domain/build/spec-build.ts). The route does not apply the operations. The browser applies them with
//   recordSection, which runs the checks and records the coverage.
// - task "build-correct": the route calls GLM 5.3 once, at its default effort, for the faults of one section of a built
//   specification (slice 11 Task 33). The body holds the text of the section, its faults, the questions that have them, the
//   questions that a condition can need, and the name index. It never holds the whole set. The browser applies the reply
//   with applyCorrection (src/domain/build/spec-correct.ts), which refuses a change to a question with no fault.
// - task "build-suggest": the route calls GLM 5.3 once, at its default effort, for the questions that the rules of a
//   specification need and that the built set does not ask (slice 11 Task 34). The body holds one part of the
//   specification, the titles of its other sections, and the questions of the set. The browser checks each suggestion with checkSuggestions
//   (src/domain/build/spec-suggest.ts). A question goes in the set only when the person accepts it.
// - task "build-rules": the route calls GLM 5.3 once, at its default effort, for the rules in a group of units of a specification (slice
//   18 Task 6). The body holds the units, the questions of the set, and the conditions that show them. The browser checks each
//   result with checkResult (src/domain/build/rules/result.ts), and it sends the units with a fault one more time.
// - task "build-ratings": the route calls GLM 5.3 once, at its default effort, for the rates in a group of units of a specification (slice
//   12 Part B Task 19). The body holds the units, the questions of the set, the conditions that show them, and for a second call the
//   items with a fault. The browser makes the rating items and checks them (src/domain/build/ratings/read-item.ts).
// - task "build-opposites": the route calls GLM 5.3 once, at its default effort, for the places where a specification disagrees with one of
//   its rules (slice 18). The body holds the words of each decline and referral, and the text of the specification. The browser checks each
//   quote (src/domain/build/rules/opposite.ts), and the person decides. The call changes no rule.
// - task "build-sections": the route calls GLM 5.3 once, at its default effort, for the places where a new subject starts in a
//   specification with no heading (slice 11 Task 35). The body holds the text of the specification only. The reply has the first
//   words of each subject and a title, never a copy of the text. The browser finds the words and cuts the text
//   (src/domain/build/spec-divide.ts). A specification with headings makes no such call.
// - task "build-checklist": the route calls GLM 5.3 once, at its default effort, for the questions that the text of one section asks for
//   (slice 11 Task 35). The body holds the title and the text of the section, and the questions that code read from its tables. The
//   browser checks each quote and each value (src/domain/build/spec-checklist-text.ts), and compares the build with the list.
// - task "write-submission": the route calls GLM 5.3 once, at its default effort, for the text of one section of a made-up
//   presentation (slice 13 Task 38). The body holds made-up answers and the words of their questions only. The route
//   checks the form of the reply. The browser proves the text against the answers (src/domain/synthetic/proof.ts).
// - task "find-personal": the route calls GLM 5.3 once, at the effort high, for the names, companies, and addresses in
//   one part of a document (slice 13 Task 42). The body holds the original text of the part only. The browser makes the
//   parts, and checks each quote against the text (src/domain/privacy/find.ts).
// - task "match-options": the route calls GLM 5.3 once, at its default effort, for the option of a full list that fits each value
//   with no match (slice 13 Task 49). The body holds those values, their questions, and the options only. The browser sends it
//   only with "Use real data", and takes an option only when it is in the list (src/jobs/submission/list-run.ts).
// - task "scheme-summary": the route calls GLM 5.3 once, at its default effort, for the summary of one unit of the facts and
//   the notes of a scheme (slice 13 Task 33): sentences, and a subject for each rule that refers or declines. The body holds
//   the texts and the ids that code gave only. The browser makes the units, and it checks the sentences and writes the rules
//   (src/domain/scheme-doc/summary.ts).
// The route of the Worker is actReply (act-stream.ts). It calls act, and it keeps the connection to the browser open in a long call.
// It logs no request body, no field of the context, no image, no model text, and no token. It stores nothing.

import { isEnvironmentName } from "../../domain/environments";
import { readCuratedContext, readListChanges, readPreviousProposal, type PreviousProposal } from "../../domain/change/context";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import { parseChanges, type ChangeSystemId, type OneChange } from "../../domain/change/one-change";
import type { Issue } from "../../domain/proposal";
import { originAllowed, type AccessAllowed, type AccessEnv } from "../access";
import { ModelError, ModelStopped, type ChatMessage, type Decider, type Model, type ModelErrorKind, type ModelReply, type ModelRequest, type ReasoningEffort } from "../model";
import type { RouteObserver } from "../usage/collector";
import type { FileKind } from "../../domain/usage/event";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeMessages } from "../prompts/one-change";
import { RULES_REQUEST_OUTPUT_NAME, rulesRequestMessages } from "../prompts/rules-request";
import { readRulesRequestContext } from "../../domain/rules/request-context";
import { parseViewRequest, type ViewRequest } from "../../domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";
import { parseCaseRequest, type CaseRequest } from "../../domain/case/case-request";
import { readCaseRequestContext } from "../../domain/case/case-request-context";
import { CASE_REQUEST_SCHEMA } from "../../domain/case/case-request-schema";
import { TARGET_STATUSES, type TargetStatus } from "../../domain/case/statuses";
import { CASE_REQUEST_OUTPUT_NAME, caseRequestMessages } from "../prompts/case-request";
import { CASE_STATUS_ANSWER_IDS, caseStatusDecision, statusOfAnswerId } from "../prompts/case-status";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { factsFromExtraction, parseExtraction, parseUnitReply, type ExtractDrop, type ExtractRepair } from "../../domain/ingest/extraction";
import { readMappingContext } from "../../domain/ingest/mapping-context";
import { EXTRACTION_SCHEMA, unitSchema } from "../../domain/ingest/mapping-schema";
import { UNIT_OUTPUT_RESERVE_TOKENS, unknownIdDrops, type UnknownIdDrop } from "../../domain/ingest/units";
import { EXTRACT_FACTS_OUTPUT_NAME, extractFactsMessages } from "../prompts/extract-facts";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionMessages } from "../prompts/map-submission";
import { chooseOptionDecision, optionAnswerId, optionOfAnswerId, readChooseOptionInput } from "../prompts/choose-option";
import { PAGE_IMAGE_MAX_CHARS } from "../../domain/ingest/page-vision";
import { readPageInput, readPageLines, readPageRequest } from "../prompts/read-page";
import { checkPlanCoverage, parsePlan, type PlanProblem, type SpecPlan } from "../../domain/build/spec-plan";
import { buildPlanRequest, readBuildPlanInput } from "../prompts/build-plan";
import { isEmptyReply, parseSectionReply, type SectionReply } from "../../domain/build/spec-build";
import { parseCorrectionReply, type CorrectionReply } from "../../domain/build/spec-correct";
import { parseSuggestReply, type SuggestReply } from "../../domain/build/spec-suggest";
import { parseRulesReply, type RulesReply } from "../../domain/build/rules/match-reply";
import { buildRulesRequest, readBuildRulesInput } from "../prompts/build-rules";
import { parseRatingsReply, type RatingsReply } from "../../domain/build/ratings/reply";
import { readOppositeReply, type OppositeReply } from "../../domain/build/rules/opposite-reply";
import { buildOppositesRequest, readBuildOppositesInput } from "../prompts/build-opposites";
import { buildRatingsRequest, readBuildRatingsInput } from "../prompts/build-ratings";
import { buildCorrectRequest, readBuildCorrectInput } from "../prompts/build-correct";
import { parseSubjects, type SubjectStart } from "../../domain/build/spec-divide";
import { parseListed, type ListedQuestion } from "../../domain/build/spec-checklist-text";
import { buildSectionsRequest, readBuildSectionsInput } from "../prompts/build-sections";
import { buildChecklistRequest, readBuildChecklistInput } from "../prompts/build-checklist";
import { buildSuggestRequest, readBuildSuggestInput } from "../prompts/build-suggest";
import { buildPageRequest, readBuildPageInput } from "../prompts/build-page";
import { parsePersonalItems, type ModelItem } from "../../domain/privacy/find";
import { parseMatches, type OptionMatch } from "../../domain/ingest/match-options";
import { matchOptionsRequest, readMatchOptionsInput } from "../prompts/match-options";
import { findPersonalRequest, readFindPersonalInput } from "../prompts/find-personal";
import { parseSummary, type ModelSummary } from "../../domain/scheme-doc/summary";
import { readSchemeSummaryInput, schemeSummaryRequest } from "../prompts/scheme-summary";
import { parseBlocks, type SectionBlock } from "../../domain/synthetic/presentation";
import { readWriteSubmissionInput, writeSubmissionRequest } from "../prompts/write-submission";

export type ActResult = { status: number; body: unknown };

// The reply of the scheme-edit task. changes holds one or more changes, in the order that they must apply. It is empty
// when the model reply is not a list of changes that parseChanges reads, and issues then holds one blocking issue.
// model and durationMs come from the model call.
export type SchemeEditReply = { changes: OneChange[]; model: string; durationMs: number; issues: Issue[] };

// The reply of the rules-request task. request is null when the model reply is not one ViewRequest, and issues then
// holds one blocking issue. The Worker parses the reply. It does not run checkViewRequest, because the rule ids and the
// other scheme ids are not in its context. The browser parses the reply again and checks it before it runs it.
export type RulesRequestReply = { request: ViewRequest | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the case-request task. request is null when the model reply is not one CaseRequest, and issues then
// holds one blocking issue. The Worker parses the reply. It does not run checkCaseRequest, because the environment and
// canWrite are not in its context. The browser parses the reply again and checks it before it runs it.
export type CaseRequestReply = { request: CaseRequest | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the case-status task. status is the label of Clef's choice, never the picker text. probabilities holds
// each of the 10 labels in Core's order. The browser compares confidence with the threshold that E6 sets.
export type CaseStatusReply = {
  status: TargetStatus;
  confidence: number;
  probabilities: Record<TargetStatus, number>;
  model: string;
  durationMs: number;
};

// The reply of the extract-facts task. facts is null when the model reply is not one list of facts that
// parseExtraction reads, and issues then holds one blocking issue. Each fact id is made by code. dropped names the place
// of each fact whose quote is not in the submission, with its quote, its value, and its label, for the note of the UI
// (Task 9j). repaired lists each fact whose wrong characters code corrected, with its quote before and after. The Worker
// stores none of them.
export type ExtractFactsReply = { facts: Fact[] | null; dropped: ExtractDrop[]; repaired: ExtractRepair[]; model: string; durationMs: number; issues: Issue[] };

// A disposition of the reply that names an id that code did not give: its place in the reply, from 0, and why. The
// report holds no id and no text of the model.
export type UnitDrop = UnknownIdDrop;

// The reply of the map-submission task. dispositions is null when the model reply is not one reply that parseUnitReply
// reads, or when it names an id that code did not give (Task 9h). issues then holds one blocking issue, and dropped
// lists each disposition with an unknown id. Each fact id in dispositions is an id that code gave, so the body holds
// no id from the model. pageIds are the pages of the unit, from the request context, never from the model. repaired
// counts the texts of the model reply whose wrong characters code corrected. It is 0 when the body holds no disposition.
export type MapSubmissionReply = { dispositions: Disposition[] | null; dropped: UnitDrop[]; repaired: number; pageIds: string[]; model: string; durationMs: number; issues: Issue[] };

// The reply of the choose-option task. option is the list's own option of Clef's choice, never Clef's text. score is
// Clef's probability of that option. probabilities holds each option of the list, in list order.
export type ChooseOptionReply = {
  option: string;
  score: number;
  probabilities: { option: string; probability: number }[];
  model: string;
  durationMs: number;
};

// The reply of the read-page task. lines holds the lines of the page, as the vision model gave them. It is null when
// the reply is not one list of lines, and issues then holds one blocking issue. The browser checks the lines.
export type ReadPageReply = { lines: string[] | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-plan task. plan is null when the model reply does not parse, or when the coverage check finds
// a problem. issues then holds one blocking issue for each kind of failure, and problems lists each problem of the
// coverage check. A problem holds a section id of the request or a place in the reply, never an id of the model.
export type BuildPlanReply = { plan: SpecPlan | null; problems: PlanProblem[]; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-page task. reply is null when the model reply does not parse, or when it builds nothing and has no
// reason. issues then holds one blocking issue. The browser records a null reply as a failed section (recordSection in
// spec-build.ts).
export type BuildPageReply = { reply: SectionReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-correct task. reply is null when the model reply does not parse, and issues then holds one blocking
// issue. The faults then stay.
export type BuildCorrectReply = { reply: CorrectionReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-suggest task. reply is null when the model reply does not parse, and issues then holds one blocking
// issue.
export type BuildSuggestReply = { reply: SuggestReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-rules task. reply is null when the model reply does not parse, and issues then holds one blocking issue. A unit
// with a wrong form has the results null, and a result with a wrong form is null in the list. The browser sends the unit again.
export type BuildRulesReply = { reply: RulesReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-ratings task. reply is null when the model reply does not parse, and issues then holds one blocking issue. An
// item with a wrong form is null in the list. The browser sends its units again.
export type BuildRatingsReply = { reply: RatingsReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-opposites task. reply is null when the model reply does not parse, and issues then holds one blocking issue. An entry
// with a wrong form is not in the list. The browser sends its rule again.
export type BuildOppositesReply = { reply: OppositeReply | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-sections task. starts is null when the model reply does not parse, and issues then holds one blocking
// issue. The Worker does not look for the quotes in the text. The browser does.
export type BuildSectionsReply = { starts: SubjectStart[] | null; general: string[]; changes: string[]; model: string; durationMs: number; issues: Issue[] };

// The reply of the build-checklist task. questions is null when the model reply does not parse, and issues then holds one blocking
// issue. The Worker does not look for the quotes in the text. The browser does.
export type BuildChecklistReply = { questions: ListedQuestion[] | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the write-submission task. blocks is null when the model reply is not the text of a section, and issues then
// holds one blocking issue. The browser reads the blocks again and proves them.
export type WriteSubmissionReply = { blocks: SectionBlock[] | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the find-personal task. items is null when the model reply is not a list of kinds and quotes, and issues then
// holds one blocking issue. The part then has no answer. The Worker stores and logs none of the items.
export type FindPersonalReply = { items: ModelItem[] | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the match-options task. matches is null when the model reply does not have exactly one match for each value, and
// issues then holds one blocking issue. The Worker stores and logs none of them.
export type MatchOptionsReply = { matches: OptionMatch[] | null; model: string; durationMs: number; issues: Issue[] };

// The reply of the scheme-summary task. summary is null when the model reply has another form, and issues then holds one
// blocking issue. A sentence can name an id that does not exist, because the browser checks the ids and counts the refused
// sentences. The Worker stores and logs none of them.
export type SchemeSummaryReply = { summary: ModelSummary | null; model: string; durationMs: number; issues: Issue[] };

// One body limit for every task.
// The curated context of a large question set can be larger. Nic chose one limit of 10 MiB for all tasks on
// 2026-11-25. A larger body gets 413, and nothing is cut.
export const MAX_BODY_BYTES = 10 * 1024 * 1024;

// The context window of GLM 5.3, in tokens (docs/specs/doing/model-analysis.md, "Facts"). The route estimates the
// tokens of the full prompt as its UTF-8 bytes divided by 3. A token of English text or JSON is often longer than
// 3 bytes, so the estimate is usually high. A prompt above the window by the estimate gets 413, so that the platform never cuts a prompt.
export const MODEL_WINDOW_TOKENS = 1_048_576;
export const BYTES_PER_TOKEN = 3;
const MAX_MESSAGE_CHARS = 20_000;
// The character limit of the submission field of the map-submission task, counted as a person counts characters.
// MAX_MESSAGE_CHARS does not apply to it. It must take each submission that the browser takes
// (SUBMISSION_MAX_CHARACTERS in src/domain/ingest/submission.ts), and stay under the model window. A test ties the
// limits together.
export const MAX_SUBMISSION_CHARS = 200_000;
// The limit of the image of the read-page task, in characters of its data URI (PAGE_IMAGE_MAX_CHARS of page-vision.ts:
// 6 MiB). The browser renders a page at 1600 pixels on its long side as a JPEG (src/jobs/submission/page-render.ts), which is
// far under it. The limit and the option words stay under MAX_BODY_BYTES, so a body at the limits never gets 413. A
// test ties the limits together.
export const MAX_PAGE_IMAGE_CHARS = PAGE_IMAGE_MAX_CHARS;

const UNREADABLE_CHANGE: Issue = {
  id: "act:unreadable-change",
  title: "The model did not give a change that Assist can read",
  reason: "The reply of the model is not a list of changes in the expected form. Nothing changes. Send the request again, or say it in other words.",
  blocking: true,
};

const UNREADABLE_REQUEST: Issue = {
  id: "act:unreadable-request",
  title: "The model did not give a view action that Assist can read",
  reason: "The reply of the model is not one view action in the expected form. Nothing changes. Send the request again, or say it in other words.",
  blocking: true,
};

const UNREADABLE_CASE_REQUEST: Issue = {
  id: "act:unreadable-case-request",
  title: "The model did not give a case action that Assist can read",
  reason: "The reply of the model is not one case action in the expected form. Nothing changes. Send the request again, or say it in other words.",
  blocking: true,
};

const UNREADABLE_FACTS: Issue = {
  id: "act:unreadable-facts",
  title: "The model did not give facts that Assist can read",
  reason: "The reply of the model is not one list of facts in the expected form. Nothing changes. Run the mapping again.",
  blocking: true,
};

const UNREADABLE_MAPPING: Issue = {
  id: "act:unreadable-mapping",
  title: "The model did not give a mapping that Assist can read",
  reason: "The reply of the model is not one mapping of facts in the expected form. Nothing changes. The pages of this unit are not covered. Run the mapping again.",
  blocking: true,
};

const UNKNOWN_FACT_ID: Issue = {
  id: "act:unknown-fact-id",
  title: "The model named a fact that Assist did not give",
  reason: "The reply of the model names a fact id or a replacement that is not one of the given facts. Nothing changes. The pages of this unit are not covered. Run the mapping again.",
  blocking: true,
};

const UNREADABLE_PAGE: Issue = {
  id: "act:unreadable-page",
  title: "The vision model did not give the lines of the page",
  reason: "The reply of the vision model is not one list of lines in the expected form. The page stays not read.",
  blocking: true,
};

const UNREADABLE_PLAN: Issue = {
  id: "act:unreadable-plan",
  title: "The model did not give a plan that Assist can read",
  reason: "The reply of the model is not one plan of pages in the expected form. No page is built. Make the plan again.",
  blocking: true,
};

// One issue for each kind of coverage problem, in the order of the problems of checkPlanCoverage.
const PLAN_PROBLEM_ISSUES: Readonly<Record<PlanProblem["kind"], Issue>> = {
  "no-pages": {
    id: "act:plan-no-pages",
    title: "The plan has no page",
    reason: "A plan must have at least one page. No page is built. Make the plan again.",
    blocking: true,
  },
  "duplicate-page": {
    id: "act:plan-duplicate-page",
    title: "The plan has two pages with the same title",
    reason: "Each page of the plan must have its own title. No page is built. Make the plan again.",
    blocking: true,
  },
  unknown: {
    id: "act:plan-unknown-section",
    title: "The plan names a section that is not in the specification",
    reason: "A page or a section that no page reads has an id that Assist did not give. No page is built. Make the plan again.",
    blocking: true,
  },
  duplicate: {
    id: "act:plan-duplicate-section",
    title: "The plan puts a section in more than one place",
    reason: "Each section must be on one page, or be listed as not used with a reason. No page is built. Make the plan again.",
    blocking: true,
  },
  missing: {
    id: "act:plan-missing-section",
    title: "The plan leaves out a section",
    reason: "Each section must be on one page, or be listed as not used with a reason. No page is built. Make the plan again.",
    blocking: true,
  },
};

const UNREADABLE_BUILD_PAGE: Issue = {
  id: "act:unreadable-build-page",
  title: "The model did not give changes for the section that Assist can read",
  reason: "The reply of the model is not one list of changes in the expected form. The section is not built. Run the section again.",
  blocking: true,
};

const EMPTY_BUILD_PAGE: Issue = {
  id: "act:build-page-empty",
  title: "The model built no part of the section and gave no reason",
  reason: "A section must have a change that is more than a new page, or a reason. The section is not built. Run the section again.",
  blocking: true,
};

const UNREADABLE_BUILD_CORRECT: Issue = {
  id: "act:unreadable-build-correct",
  title: "The model did not give a correction that Assist can read",
  reason: "The reply of the model is not one correction in the expected form. The questions of the section stay as they are.",
  blocking: true,
};

const UNREADABLE_BUILD_SUGGEST: Issue = {
  id: "act:unreadable-build-suggest",
  title: "The model did not give suggestions that Assist can read",
  reason: "The reply of the model is not one list of suggestions in the expected form. The build stays as it is.",
  blocking: true,
};

const UNREADABLE_BUILD_RULES: Issue = {
  id: "act:unreadable-build-rules",
  title: "The model did not give rules that Assist can read",
  reason: "The reply of the model is not one list of units in the expected form. This part of the specification has no rules. Run it again.",
  blocking: true,
};

const UNREADABLE_BUILD_RATINGS: Issue = {
  id: "act:unreadable-build-ratings",
  title: "The model did not give rates that Assist can read",
  reason: "The reply of the model is not one list of rating items in the expected form. This part of the specification has no rates. Run it again.",
  blocking: true,
};

const UNREADABLE_BUILD_OPPOSITES: Issue = {
  id: "act:unreadable-build-opposites",
  title: "The model did not give a comparison that Assist can read",
  reason: "The reply of the model is not one list of rules in the expected form. Assist did not compare these rules with the whole specification. Run it again.",
  blocking: true,
};

const UNREADABLE_BUILD_SECTIONS: Issue = {
  id: "act:unreadable-build-sections",
  title: "The model did not give sections that Assist can read",
  reason: "The reply of the model is not one list of subjects in the expected form. Assist cuts the text at paragraphs.",
  blocking: true,
};

const UNREADABLE_BUILD_CHECKLIST: Issue = {
  id: "act:unreadable-build-checklist",
  title: "The model did not give questions that Assist can read",
  reason: "The reply of the model is not one list of questions in the expected form. Assist does not check the text of this section.",
  blocking: true,
};

const UNREADABLE_SUBMISSION: Issue = {
  id: "act:unreadable-submission",
  title: "The model did not give a text that Assist can read",
  reason: "The reply of the model is not one section of a presentation in the expected form. The section has no text. Write the presentation again.",
  blocking: true,
};

const UNREADABLE_PERSONAL: Issue = {
  id: "act:unreadable-personal",
  title: "The model did not give a list that Assist can read",
  reason: "The reply of the model is not one list of personal data in the expected form. This part of the document is not checked. Send the part again.",
  blocking: true,
};

const UNREADABLE_MATCHES: Issue = {
  id: "act:unreadable-matches",
  title: "The model did not give matches that Assist can read",
  reason: "The reply of the model does not have one match for each value in the expected form. The values have no suggestion. Choose the options yourself.",
  blocking: true,
};

const UNREADABLE_SUMMARY: Issue = {
  id: "act:unreadable-summary",
  title: "The model did not give a summary that Assist can read",
  reason: "The reply of the model does not have the expected form. Send this part of the scheme again.",
  blocking: true,
};

function error(status: number, code: string, message: string): ActResult {
  return { status, body: { error: code, message } };
}

const bad = (message: string): ActResult => error(400, "bad_request", message);
const tooLarge = (): ActResult => error(413, "too_large", "The request is too large.");

// The media type must be application/json. Parameters such as charset are ignored. Case is ignored.
// Another type gives 415. A cross-origin page cannot send this type without a CORS preflight,
// and the Worker answers no preflight, so another page or local tool cannot send a simple POST.
export function isJson(request: Request): boolean {
  const type = request.headers.get("Content-Type");
  return type !== null && type.split(";")[0]!.trim().toLowerCase() === "application/json";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function act(
  request: Request,
  env: AccessEnv,
  access: AccessAllowed | "local",
  model: Model,
  decider: Decider,
  observer?: RouteObserver,
): Promise<ActResult> {
  if (request.method !== "POST") return error(405, "method_not_allowed", "Use POST.");

  const url = new URL(request.url);
  const local = access === "local";
  if (!originAllowed(request, url, env, local)) {
    return error(403, "forbidden_origin", "The request must come from the Assist page.");
  }

  if (!isJson(request)) return error(415, "unsupported_media_type", "The request must be application/json.");

  if (access !== "local") {
    if (!isEnvironmentName(access.environment)) return error(500, "unknown_environment", "The Worker environment is not known.");
    if (access.accountId === null) return error(403, "no_account", "Your SchemeServe session has no account id.");
  }

  // Refuse a large body before the read when Content-Length states its size.
  // A chunked body has no Content-Length, so the read counts the bytes and stops when the count passes the limit.
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) return tooLarge();
  const read = await readLimited(request, MAX_BODY_BYTES);
  if (read === null) return tooLarge();
  const { text: raw, bytes: requestBytes } = read;
  observer?.measure({ requestBytes });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad("The request body must be JSON.");
  }
  if (!isObject(body)) return bad("The request body must be an object with a task.");
  if (body.task === "scheme-edit") return schemeEdit(body, model);
  if (body.task === "rules-request") return rulesRequest(body, model);
  if (body.task === "case-request") return caseRequest(body, model);
  if (body.task === "case-status") return caseStatus(body, decider, observer);
  if (body.task === "extract-facts") return extractFacts(body, model, observer);
  if (body.task === "map-submission") return mapSubmission(body, model, observer);
  if (body.task === "choose-option") return chooseOption(body, decider, observer);
  if (body.task === "read-page") return readPage(body, model, observer);
  if (body.task === "build-plan") return buildPlan(body, model);
  if (body.task === "build-page") return buildPageTask(body, model);
  if (body.task === "build-correct") return buildCorrectTask(body, model);
  if (body.task === "build-suggest") return buildSuggestTask(body, model);
  if (body.task === "build-rules") return buildRulesTask(body, model);
  if (body.task === "build-ratings") return buildRatingsTask(body, model);
  if (body.task === "build-opposites") return buildOppositesTask(body, model);
  if (body.task === "build-sections") return buildSectionsTask(body, model);
  if (body.task === "build-checklist") return buildChecklistTask(body, model);
  if (body.task === "write-submission") return writeSubmission(body, model);
  if (body.task === "find-personal") return findPersonalTask(body, model, observer);
  if (body.task === "match-options") return matchOptionsTask(body, model);
  if (body.task === "scheme-summary") return schemeSummaryTask(body, model);
  return bad("task must be scheme-edit, rules-request, case-request, case-status, extract-facts, map-submission, choose-option, read-page, build-plan, build-page, build-correct, build-suggest, build-rules, build-ratings, build-opposites, build-sections, build-checklist, write-submission, find-personal, match-options, or scheme-summary.");
}

// Read the body as text, with its count of bytes. Return null as soon as the byte count passes maxBytes, so that a large
// body is never held in full. The decoder replaces bytes that are not UTF-8, as Request.text() does.
export async function readLimited(request: Request, maxBytes: number): Promise<{ text: string; bytes: number } | null> {
  if (request.body === null) return { text: "", bytes: 0 };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return { text: parts.join(""), bytes };
}

// A high estimate of the tokens of the full prompt: the UTF-8 bytes of each message, divided by 3.
function estimatedTokens(messages: readonly ChatMessage[]): number {
  const encoder = new TextEncoder();
  const bytes = messages.reduce((total, message) => total + encoder.encode(message.content).length, 0);
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

// The HTTP status of a model error.
// - rate-limited: 429.
// - too-large: 413. Code measured the input before the call and refused it, as for too_large_for_model.
// - bad-request: 500. Assist built a request that the model does not accept. It is an Assist fault, not a platform fault.
// - Any other kind: 502. The platform or the model failed.
export function modelErrorStatus(kind: ModelErrorKind): number {
  switch (kind) {
    case "rate-limited":
      return 429;
    case "too-large":
      return 413;
    case "bad-request":
      return 500;
    default:
      return 502;
  }
}

// Make one model call. A model error gives the status of modelErrorStatus. 499 is the usual status in a log for a browser that left.
// Only the usage event shows it.
async function runCall<T>(call: () => Promise<T>): Promise<T | ActResult> {
  try {
    return await call();
  } catch (caught) {
    if (caught instanceof ModelStopped) return error(499, "stopped", "The browser stopped the request.");
    const failure = caught instanceof ModelError ? caught : new ModelError("failed");
    // Log the kind, and the HTTP status and the Workers AI code when the platform gave them, as numbers only (Task 9o).
    // The error holds no platform text and no model text.
    const detail = { ...(failure.status === undefined ? {} : { status: failure.status }), ...(failure.code === undefined ? {} : { code: failure.code }) };
    console.warn(JSON.stringify({ event: "act.model_error", kind: failure.kind, ...detail }));
    const result = error(modelErrorStatus(failure.kind), failure.kind, failure.message);
    // The body gives the code only, as a number, so that the UI can show it. silent tells the build to make the call one more time.
    const more = { ...(failure.code === undefined ? {} : { code: failure.code }), ...(failure.silent ? { silent: true } : {}) };
    return { ...result, body: { ...(result.body as Record<string, unknown>), ...more } };
  }
}

// Call the model once.
function runModel(model: Model, request: ModelRequest): Promise<ModelReply | ActResult> {
  return runCall(() => model.run(request));
}

// The scheme-edit task. The body holds task, request, and context. It can hold previous: the record of the previous
// proposal on the same scheme, with names only (slice 2a Task 9). It can hold listChanges: the system id changes of the
// list items of a mixed request, with names only (slice 15 Task 5). It can hold answered: the question of the chat that the last
// message of the request answers (slice 13 Task 16). It holds no other key.
export const SCHEME_EDIT_KEYS: readonly string[] = ["task", "request", "context", "previous", "listChanges", "answered"];

async function schemeEdit(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  if (Object.keys(body).some((key) => !SCHEME_EDIT_KEYS.includes(key)))
    return bad("The scheme-edit body can hold only task, request, context, previous, listChanges, and answered.");
  const { request } = body;
  if (typeof request !== "string" || !request.trim()) return bad("request must be text that is not empty.");
  if (request.length > MAX_MESSAGE_CHARS) return bad(`request can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  const read = readCuratedContext(body.context);
  if (!read.ok) return bad(read.message);
  const { context } = read;
  // The record of the previous proposal is optional (slice 2a Task 9). When the key is there, it must read strictly.
  let previous: PreviousProposal | undefined;
  if (Object.hasOwn(body, "previous")) {
    const readPrevious = readPreviousProposal(body.previous);
    if (!readPrevious.ok) return bad(readPrevious.message);
    previous = readPrevious.previous;
  }

  // The system id changes of the list are optional. When the key is there, they must read strictly.
  let listChanges: ChangeSystemId[] | undefined;
  if (Object.hasOwn(body, "listChanges")) {
    const readList = readListChanges(body.listChanges);
    if (!readList.ok) return bad(readList.message);
    listChanges = readList.listChanges;
  }

  const { answered } = body;
  if (Object.hasOwn(body, "answered")) {
    if (typeof answered !== "string" || !answered.trim()) return bad("answered must be text that is not empty.");
    if (answered.length > MAX_MESSAGE_CHARS) return bad(`answered can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  }

  const messages = oneChangeMessages(context, request, previous, listChanges, answered as string | undefined);
  if (estimatedTokens(messages) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The question set is too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "scheme-edit",
    messages,
    // The method of the accepted E1 run (docs/model-results.md, "Choices"). No token cap and no reasoning setting.
    output: { method: "response_format", name: ONE_CHANGE_OUTPUT_NAME, schema: CHANGES_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;

  // An empty list or one change that does not parse gives the blocking issue, and no change goes back.
  const parsed = parseChanges(reply.value);
  const result: SchemeEditReply = parsed.ok
    ? { changes: parsed.changes, model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { changes: [], model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_CHANGE] };
  return { status: 200, body: result };
}

// The rules-request task. The body holds exactly task, request, and context. The context holds only the fields of
// RulesRequestContext, so a rule body, a case, or an answer gives 400.
async function rulesRequest(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "request" && key !== "context"))
    return bad("The rules-request body can hold only task, request, and context.");
  const { request } = body;
  if (typeof request !== "string" || !request.trim()) return bad("request must be text that is not empty.");
  if (request.length > MAX_MESSAGE_CHARS) return bad(`request can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  const read = readRulesRequestContext(body.context);
  if (!read.ok) return bad(read.message);

  const messages = rulesRequestMessages(read.context, request);
  if (estimatedTokens(messages) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The context of the scheme is too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "rules-request",
    messages,
    // The E5 run of 2026-11-26 kept response_format with strict on (docs/model-results.md, "E5").
    // No token cap and no reasoning setting.
    output: { method: "response_format", name: RULES_REQUEST_OUTPUT_NAME, schema: VIEW_REQUEST_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;

  const parsed = parseViewRequest(reply.value);
  const result: RulesRequestReply = parsed.ok
    ? { request: parsed.request, model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { request: null, model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_REQUEST] };
  return { status: 200, body: result };
}

// The request text of a case task: text that is not blank, with no more than MAX_MESSAGE_CHARS characters.
function caseRequestText(request: unknown): string | ActResult {
  if (typeof request !== "string" || !request.trim()) return bad("request must be text that is not empty.");
  if (request.length > MAX_MESSAGE_CHARS) return bad(`request can hold no more than ${MAX_MESSAGE_CHARS} characters.`);
  return request;
}

// The case-request task. The body holds exactly task, request, and context. The context holds only today, the open
// scheme id, and the open case id, so an answer, a record list, or a client name gives 400.
async function caseRequest(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "request" && key !== "context"))
    return bad("The case-request body can hold only task, request, and context.");
  const request = caseRequestText(body.request);
  if (typeof request !== "string") return request;
  const read = readCaseRequestContext(body.context);
  if (!read.ok) return bad(read.message);

  // The context has a fixed size and the request has a limit, so the prompt is far below the model window.
  const reply = await runModel(model, {
    task: "case-request",
    messages: caseRequestMessages(read.context, request),
    // The method of the act route for E5 (docs/model-results.md, "Choices"). E6 measures it for this task.
    // No token cap and no reasoning setting.
    output: { method: "response_format", name: CASE_REQUEST_OUTPUT_NAME, schema: CASE_REQUEST_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;

  const parsed = parseCaseRequest(reply.value);
  const result: CaseRequestReply = parsed.ok
    ? { request: parsed.request, model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { request: null, model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_CASE_REQUEST] };
  return { status: 200, body: result };
}

// The case-status task. The body holds exactly task and request. Clef gets the request text alone as the state.
// The decider measures the input before the call. An input that may not fit gives 413, and Clef never cuts a state.
async function caseStatus(body: Record<string, unknown>, decider: Decider, observer?: RouteObserver): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "request")) return bad("The case-status body can hold only task and request.");
  const request = caseRequestText(body.request);
  if (typeof request !== "string") return request;

  observer?.measure({ task: "case-status" });
  const reply = await runCall(() => decider.decide(caseStatusDecision(request)));
  if ("status" in reply) return reply;

  // The decider reads the reply strictly against the 10 answer ids, so the choice always has a label.
  const status = statusOfAnswerId(reply.choice);
  if (status === undefined) return error(502, "bad-reply", new ModelError("bad-reply").message);
  const probabilities = Object.fromEntries(
    TARGET_STATUSES.map((label) => [label, reply.probabilities[CASE_STATUS_ANSWER_IDS[label]] ?? 0]),
  ) as Record<TargetStatus, number>;
  const result: CaseStatusReply = { status, confidence: reply.confidence, probabilities, model: reply.model, durationMs: reply.durationMs };
  return { status: 200, body: result };
}

// The count of characters as a person counts them: a character outside the basic plane counts once. It stops at limit + 1.
function characterCount(text: string, limit: number): number {
  let count = 0;
  for (const _ of text) {
    count += 1;
    if (count > limit) break;
  }
  return count;
}

// The submission of an extract-facts or a map-submission body, or the text of a 400.
function readSubmission(value: unknown): string | ActResult {
  if (typeof value !== "string" || !value.trim()) return bad("submission must be text that is not empty.");
  if (characterCount(value, MAX_SUBMISSION_CHARS) > MAX_SUBMISSION_CHARS) return bad(`submission can hold no more than ${MAX_SUBMISSION_CHARS} characters.`);
  return value;
}

// The reasoning effort of the extract-facts and map-submission tasks, Nic, 2026-12-26. In E3, high
// gives the same quality as the default max, with about 5 times less waiting time and about 4 times less cost
// (docs/model-results.md). max has one run. find-personal has its own effort, in its prompt module. A body cannot set the effort.
const MAPPING_EFFORT: ReasoningEffort = "high";

// The reasoning effort of the build-sections, build-checklist, and build-suggest tasks, Nic, 2026-12-26. In E4 with the plain
// specification, one run at the default took 130 s to find the sections, 1146 s to the end of the list calls, and 130 s for the
// suggestions. One run at high took 20 s, 33 s, and 63 s. Its quality was not lower. There is one run for each setting (docs/model-results.md).
// The runner of E4 uses this constant too.
export const BUILD_READING_EFFORT: ReasoningEffort = "high";

// The extract-facts task. The body holds exactly task and submission. The model gets the submission alone.
async function extractFacts(body: Record<string, unknown>, model: Model, observer?: RouteObserver): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "submission")) return bad("The extract-facts body can hold only task and submission.");
  const submission = readSubmission(body.submission);
  if (typeof submission !== "string") return submission;
  observer?.measure({ submissionChars: characterCount(submission, MAX_SUBMISSION_CHARS) });
  const messages = extractFactsMessages(submission);
  if (estimatedTokens(messages) + UNIT_OUTPUT_RESERVE_TOKENS > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The submission is too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "extract-facts",
    messages,
    // Spec A5: response_format with strict on. No token cap. The effort is MAPPING_EFFORT.
    effort: MAPPING_EFFORT,
    output: { method: "response_format", name: EXTRACT_FACTS_OUTPUT_NAME, schema: EXTRACTION_SCHEMA, strict: true },
  });
  if ("status" in reply) return reply;
  const parsed = parseExtraction(reply.value);
  const result: ExtractFactsReply = parsed.ok
    ? { ...factsFromExtraction(parsed.facts, submission), model: reply.model, durationMs: reply.durationMs, issues: [] }
    : { facts: null, dropped: [], repaired: [], model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_FACTS] };
  return { status: 200, body: result };
}

// The ids that code gives: "fact-<n>" from 1.
const FACT_ID = /^fact-[1-9]\d*$/;

// The facts of a map-submission body: a list of { id, label, value, quote }, each id once, each an id that code gives.
// Any other shape gives the text of a 400. The list holds at least one fact, because the schema of the call needs at
// least one fact id (unitSchema). The browser sends no unit call when there is no fact.
function readFacts(value: unknown): Pick<Fact, "id" | "label" | "value" | "quote">[] | string {
  if (!Array.isArray(value)) return "facts must be a list.";
  if (value.length === 0) return "facts must hold at least one fact.";
  const facts: Pick<Fact, "id" | "label" | "value" | "quote">[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return "Each fact must be an object.";
    const fields = item as Record<string, unknown>;
    const keys = Object.keys(fields);
    if (keys.length !== 4 || !["id", "label", "value", "quote"].every((key) => Object.hasOwn(fields, key))) return "Each fact holds exactly id, label, value, and quote.";
    const { id, label, value: text, quote } = fields;
    if (typeof id !== "string" || !FACT_ID.test(id) || ids.has(id)) return "Each fact id must be an id that code gives, once.";
    if (typeof label !== "string" || typeof text !== "string" || typeof quote !== "string" || !quote.trim()) return "The label, the value, and the quote of a fact must be text.";
    ids.add(id);
    facts.push({ id, label, value: text, quote });
  }
  return facts;
}

// The map-submission task. The body holds exactly task, submission, context, and facts. The context holds only the
// fields of MappingContext, so an answer, a case, or an id of a scheme, a case, a client, or an agent gives 400.
async function mapSubmission(body: Record<string, unknown>, model: Model, observer?: RouteObserver): Promise<ActResult> {
  if (Object.keys(body).some((key) => key !== "task" && key !== "submission" && key !== "context" && key !== "facts"))
    return bad("The map-submission body can hold only task, submission, context, and facts.");
  const submission = readSubmission(body.submission);
  if (typeof submission !== "string") return submission;
  const read = readMappingContext(body.context);
  if (!read.ok) return bad(read.message);
  const { context } = read;
  const facts = readFacts(body.facts);
  if (typeof facts === "string") return bad(facts);

  observer?.measure({ submissionChars: characterCount(submission, MAX_SUBMISSION_CHARS), unitPages: context.pages.length, facts: facts.length });
  const messages = mapSubmissionMessages(context, facts, submission);
  // The browser slices the context into units of whole pages (sliceForModel). A unit that leaves no room for the
  // output reserve gets 413, and nothing is cut. The reserve is room in the window, not a cap on the output.
  if (estimatedTokens(messages) + UNIT_OUTPUT_RESERVE_TOKENS > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The submission and the pages of this unit are too large for one model call.");
  }
  const reply = await runModel(model, {
    task: "map-submission",
    messages,
    // Spec A5: response_format with strict on. No token cap. The effort is MAPPING_EFFORT.
    effort: MAPPING_EFFORT,
    // Task 9h: the schema lists the fact ids of the body in an enum, so the model cannot write another id.
    output: { method: "response_format", name: MAP_SUBMISSION_OUTPUT_NAME, schema: unitSchema(facts.map((fact) => fact.id)), strict: true },
  });
  if ("status" in reply) return reply;

  const pageIds = context.pages.map((page) => page.pageId);
  const parsed = parseUnitReply(reply.value);
  if (!parsed.ok) {
    const result: MapSubmissionReply = { dispositions: null, dropped: [], repaired: 0, pageIds, model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_MAPPING] };
    return { status: 200, body: result };
  }
  // A reply that names an id that code did not give is a failed unit (Task 9h). The body then holds no disposition, so
  // no id of the model reaches the body (A12), and no fact of the unit gets a silent "not mapped".
  const dropped = unknownIdDrops(parsed.dispositions, new Set(facts.map((fact) => fact.id)));
  const result: MapSubmissionReply =
    dropped.length > 0
      ? { dispositions: null, dropped, repaired: 0, pageIds, model: reply.model, durationMs: reply.durationMs, issues: [UNKNOWN_FACT_ID] }
      : { dispositions: parsed.dispositions, dropped, repaired: parsed.repaired, pageIds, model: reply.model, durationMs: reply.durationMs, issues: [] };
  return { status: 200, body: result };
}

// The choose-option task. Clef gets one fact value and one option list, or one gate with its evidence. The decider
// measures the input before the call. An input that may not fit gives 413, and Clef never cuts a state. An error never
// gives a default option.
async function chooseOption(body: Record<string, unknown>, decider: Decider, observer?: RouteObserver): Promise<ActResult> {
  const input = readChooseOptionInput(body, ["task"]);
  if (typeof input === "string") return bad(input);

  observer?.measure({ task: "choose-option" });
  const reply = await runCall(() => decider.decide(chooseOptionDecision(input)));
  if ("status" in reply) return reply;

  // The decider reads the reply strictly against the answer ids, so the choice always has an option.
  const option = optionOfAnswerId(input.options, reply.choice);
  if (option === undefined) return error(502, "bad-reply", new ModelError("bad-reply").message);
  const probabilities = input.options.map((item, index) => ({ option: item, probability: reply.probabilities[optionAnswerId(index)] ?? 0 }));
  const result: ChooseOptionReply = { option, score: reply.probabilities[reply.choice] ?? 0, probabilities, model: reply.model, durationMs: reply.durationMs };
  return { status: 200, body: result };
}

// The kind and the bytes of a page image. readPageInput accepts only a PNG or a JPEG as padded base64.
function imageSize(uri: string): { fileKind: FileKind; fileBytes: number } {
  const data = uri.slice(uri.indexOf(",") + 1);
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return { fileKind: uri.startsWith("data:image/png") ? "png" : "jpeg", fileBytes: (data.length / 4) * 3 - padding };
}

// The read-page task. The body holds task, image, and options. For a page of a specification it also holds document, which gives the workflow of
// the usage event. The prompt is the same. The image goes to the model for this one call.
// The route keeps no copy and logs no field. max_tokens is the room left in the window of the vision model, because its
// default is 256 tokens: a high estimate of the text tokens and the image reserve are taken from the window.
async function readPage(body: Record<string, unknown>, model: Model, observer?: RouteObserver): Promise<ActResult> {
  const input = readPageInput(body, ["task", "document"]);
  if (typeof input === "string") return bad(input);
  if (body.document !== undefined && body.document !== "specification") return bad("document can only be specification.");
  if (body.document === "specification") observer?.measure({ workflow: "build" });
  observer?.measure(imageSize(input.image));
  // The same request as the read-page method of the eval Worker (eval/worker.ts).
  const request = readPageRequest(input.image, input.options);
  if (request.maxTokens <= 0) return error(413, "too_large_for_model", "The option words of the page are too large for one model call.");
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;
  const lines = readPageLines(reply.value);
  const result: ReadPageReply =
    lines === null
      ? { lines: null, model: reply.model, durationMs: reply.durationMs, issues: [UNREADABLE_PAGE] }
      : { lines, model: reply.model, durationMs: reply.durationMs, issues: [] };
  return { status: 200, body: result };
}

// The build-plan task. The body holds exactly task, sections, and pageTitles. Each section holds only its id and its
// title, so the text of a section gives 400. The route sends no effort and no token cap. It keeps no copy and logs no
// field. The model text of the plan goes back only after the coverage check passes.
async function buildPlan(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildPlanInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildPlanRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The titles of the specification are too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const failed = (issues: Issue[], problems: PlanProblem[]): ActResult => {
    const result: BuildPlanReply = { plan: null, problems, model: reply.model, durationMs: reply.durationMs, issues };
    return { status: 200, body: result };
  };
  const parsed = parsePlan(reply.value);
  if (!parsed.ok) return failed([UNREADABLE_PLAN], []);
  const problems = checkPlanCoverage(parsed.plan, input.sections.map((section) => section.id));
  if (problems.length > 0) {
    const kinds = [...new Set(problems.map((problem) => problem.kind))];
    return failed(kinds.map((kind) => PLAN_PROBLEM_ISSUES[kind]), problems);
  }
  const result: BuildPlanReply = { plan: parsed.plan, problems: [], model: reply.model, durationMs: reply.durationMs, issues: [] };
  return { status: 200, body: result };
}

// The build-page task. The body holds task, pageTitle, pageId, section, index, and maybe others. The index holds page ids, page
// titles, and form names only, so a question text gives 400. The route sends no effort and no token cap. It keeps no
// copy and logs no field. The route does not apply the operations.
async function buildPageTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildPageInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildPageRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The section is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseSectionReply(reply.value, { needsConditions: true, unseen: (input.others ?? []).map(({ id }) => id) });
  const issue = !parsed.ok ? UNREADABLE_BUILD_PAGE : isEmptyReply(parsed.reply) ? EMPTY_BUILD_PAGE : null;
  const result: BuildPageReply = { reply: parsed.ok && issue === null ? parsed.reply : null, model: reply.model, durationMs: reply.durationMs, issues: issue === null ? [] : [issue] };
  return { status: 200, body: result };
}

// The build-correct task. The body holds exactly task and the fields of CorrectionInput. The route sends no effort and no
// token cap. It keeps no copy and logs no field.
async function buildCorrectTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildCorrectInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildCorrectRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The section is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseCorrectionReply(reply.value);
  const result: BuildCorrectReply = { reply: parsed.ok ? parsed.reply : null, model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_CORRECT] };
  return { status: 200, body: result };
}

// The build-suggest task. The body holds exactly task, sections, otherSections, and pages. The effort is BUILD_READING_EFFORT, with
// no token cap. It keeps no copy and logs no field.
async function buildSuggestTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildSuggestInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = { ...buildSuggestRequest(input), effort: BUILD_READING_EFFORT };
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The specification and the question set are too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseSuggestReply(reply.value);
  const result: BuildSuggestReply = { reply: parsed.ok ? parsed.reply : null, model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_SUGGEST] };
  return { status: 200, body: result };
}

// The build-rules task. The body holds exactly task, units, pages, and shownWhen. The route sends no effort and no token cap. It keeps no
// copy and logs no field.
async function buildRulesTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildRulesInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildRulesRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "This part of the specification and the question set are too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseRulesReply(reply.value);
  const result: BuildRulesReply = { reply: parsed.ok ? parsed.reply : null, model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_RULES] };
  return { status: 200, body: result };
}

// The build-ratings task. The body holds task, units, pages, shownWhen, and earlier for a second call. The route sends no effort and no
// token cap. It keeps no copy and logs no field.
async function buildRatingsTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildRatingsInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildRatingsRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "This part of the specification and the question set are too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseRatingsReply(reply.value);
  const result: BuildRatingsReply = { reply: parsed.ok ? parsed.reply : null, model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_RATINGS] };
  return { status: 200, body: result };
}

// The build-opposites task. The body holds task, rules, and sections. The effort is OPPOSITES_EFFORT of the prompt module, with no token cap.
// It keeps no copy and logs no field.
async function buildOppositesTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildOppositesInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = buildOppositesRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The specification and its rules are too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = readOppositeReply(reply.value);
  const result: BuildOppositesReply = { reply: parsed, model: reply.model, durationMs: reply.durationMs, issues: parsed === null ? [UNREADABLE_BUILD_OPPOSITES] : [] };
  return { status: 200, body: result };
}

// The build-sections task. The body holds task, text, and part for a part of a long text only, so a file name gives 400. The effort is BUILD_READING_EFFORT, with no
// token cap. It keeps no copy and logs no field.
async function buildSectionsTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildSectionsInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = { ...buildSectionsRequest(input), effort: BUILD_READING_EFFORT };
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The specification is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseSubjects(reply.value);
  const result: BuildSectionsReply = { starts: parsed.ok ? parsed.starts : null, general: parsed.ok ? parsed.general : [], changes: parsed.ok ? parsed.changes : [], model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_SECTIONS] };
  return { status: 200, body: result };
}

// The build-checklist task. The body holds exactly task, section, and known, so a build or a file name gives 400. The effort is
// BUILD_READING_EFFORT, with no token cap. It keeps no copy and logs no field.
async function buildChecklistTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readBuildChecklistInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = { ...buildChecklistRequest(input), effort: BUILD_READING_EFFORT };
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The section is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const parsed = parseListed(reply.value);
  const result: BuildChecklistReply = { questions: parsed.ok ? parsed.questions : null, model: reply.model, durationMs: reply.durationMs, issues: parsed.ok ? [] : [UNREADABLE_BUILD_CHECKLIST] };
  return { status: 200, body: result };
}

// The write-submission task. The body holds exactly task, style, section, items, and again. An item holds its id, the words
// of its question, its kind, its values, and its row, so a case, a scheme id, or an option list gives 400. The route sends no
// effort and no token cap. It keeps no copy and logs no field.
async function writeSubmission(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readWriteSubmissionInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = writeSubmissionRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The section is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;

  const value = isObject(reply.value) ? reply.value.blocks : undefined;
  const blocks = parseBlocks(value, input.items.map(({ id }) => id));
  const result: WriteSubmissionReply = { blocks, model: reply.model, durationMs: reply.durationMs, issues: blocks === null ? [UNREADABLE_SUBMISSION] : [] };
  return { status: 200, body: result };
}

// The find-personal task. The body holds exactly task and text, so a file name or a case gives 400. The route sends the effort
// high and no token cap. It keeps no copy and logs no field.
async function findPersonalTask(body: Record<string, unknown>, model: Model, observer?: RouteObserver): Promise<ActResult> {
  const input = readFindPersonalInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  observer?.measure({ submissionChars: characterCount(input.text, MAX_SUBMISSION_CHARS) });
  const reply = await runModel(model, findPersonalRequest(input.text));
  if ("status" in reply) return reply;
  const items = parsePersonalItems(reply.value);
  const result: FindPersonalReply = { items, model: reply.model, durationMs: reply.durationMs, issues: items === null ? [UNREADABLE_PERSONAL] : [] };
  return { status: 200, body: result };
}

// The match-options task. The body holds exactly task, values, and options, so a scheme id or a case gives 400. The browser
// puts a long list in parts (listParts). A list that leaves no room for the reply gets 413, and nothing is cut. The route sends no
// effort and no token cap. It keeps no copy and logs no field.
async function matchOptionsTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readMatchOptionsInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = matchOptionsRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) + UNIT_OUTPUT_RESERVE_TOKENS > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The list is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;
  const matches = parseMatches(reply.value, input.values.map(({ id }) => id));
  const result: MatchOptionsReply = { matches, model: reply.model, durationMs: reply.durationMs, issues: matches === null ? [UNREADABLE_MATCHES] : [] };
  return { status: 200, body: result };
}

// The scheme-summary task. The body holds exactly task and items, so a scheme id, a case, or the author of a note gives 400. A
// unit that leaves no room for the reply gets 413, and nothing is cut. The route sends no effort and no token cap. It keeps no copy
// and logs no field.
async function schemeSummaryTask(body: Record<string, unknown>, model: Model): Promise<ActResult> {
  const input = readSchemeSummaryInput(body, ["task"]);
  if (typeof input === "string") return bad(input);
  const request = schemeSummaryRequest(input);
  if (estimatedTokens(request.messages as ChatMessage[]) + UNIT_OUTPUT_RESERVE_TOKENS > MODEL_WINDOW_TOKENS) {
    return error(413, "too_large_for_model", "The unit is too large for one model call.");
  }
  const reply = await runModel(model, request);
  if ("status" in reply) return reply;
  const summary = parseSummary(reply.value);
  const result: SchemeSummaryReply = { summary, model: reply.model, durationMs: reply.durationMs, issues: summary === null ? [UNREADABLE_SUMMARY] : [] };
  return { status: 200, body: result };
}
