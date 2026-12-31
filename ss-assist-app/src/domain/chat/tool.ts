import type { EnvironmentName } from "../environments";
import type { RatingEntry } from "../bundle/rating-lookups";
import type { RiskGroupRecord, SchemeInsurer } from "../change/insurers";
import type { DataLookup } from "../change/lookups";
import type { RuleCheckInput } from "../checks/rules/types";
import type { ParseIssue } from "../question-set/parse";
import type { ClientDetail } from "../case/clients";
import type { ParsedHistory } from "../case/history";
import type { ParsedReferrals, ReferralReasons } from "../case/referrals";
import type { Note, NoteItem } from "../notes/note";
import type { Mapping } from "../ingest/facts";
import type { Decision } from "../ingest/resolve";
import type { ReviewModel } from "../ingest/review";
import type { Submission } from "../ingest/submission";
import type { PersonalData } from "../privacy/known-values";
import type { ListSchemeCasesRequest } from "../case/case-request";
import type { TargetStatus } from "../case/statuses";
import type { CaseAnswer, CaseRecord } from "../rule-test/case";
import type { InsurerNames } from "../rules/insurer-label";
import type { SessionLogView } from "../session-log/log";
import type { ReportWords } from "../session-log/report";
import type { RuleProblem } from "../rules/parse";
import type { RulesViewState } from "../rules/filter";
import type { Rule } from "../rules/types";
import type { TestRequest, ViewRequest } from "../rules/view-request";
import type { QuestionTexts } from "../rules/words";
import type { OutcomeControl } from "../synthetic/outcome";
import type { Shares, SourceName } from "./sources";

// The parts of a chat tool. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Tools" and "The injection boundary".
// The Worker reads the definitions, and the browser runs the calls. So this folder has no network and no client import.

export type JsonSchema = Readonly<Record<string, unknown>>;

// One tool call of a model reply. arguments is the JSON text that the model gave. Nothing has checked it.
export type ToolCall = Readonly<{ id: string; name: string; arguments: string }>;

// A read that failed. kind is an ApiFailureKind of the client, or "not-opened" for a view that did not open.
export type ToolFailure = Readonly<{ kind: string; status?: number }>;

// The part of the client's ApiResult that a tool reads.
export type ReadResult<T> = Readonly<{ ok: true; data: T }> | (Readonly<{ ok: false }> & ToolFailure);

// full is true when Core gave a whole page, so more schemes can match.
export type FoundSchemes = Readonly<{ items: readonly Readonly<{ schemeId: number; name: string }>[]; full: boolean }>;

export type OpenScheme = Readonly<{ schemeId: number; name: string; version: "saved" | "published" }>;

// The rules of a scheme as the rules view reads them. notRead has one fixed text for each part that Assist did not read.
export type SchemeRules = Readonly<{
  // The number of rules that SchemeServe sent, read or not.
  total: number;
  rules: readonly Rule[];
  problems: readonly RuleProblem[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  // The questions with a fixed list of answers, by name (choiceQuestionNames). Absent when Assist did not read the set.
  choiceQuestions?: ReadonlySet<string>;
  checkSources: Omit<RuleCheckInput, "rules">;
  notRead: readonly string[];
}>;

// The records of a list, and the count that SchemeServe reported. The two can differ.
export type CountedRecords = Readonly<{ items: readonly Readonly<Record<string, unknown>>[]; reported: number }>;

// The kind of the failure when the lookup is the notes lookup of a scheme.
export const NOTES_LOOKUP = "notes-lookup";

// Some rows of a lookup, in the order of the read. rowCount is the count of all its rows.
export type LookupRows = Readonly<{ dataLookupId: number; displayName: string; columns: readonly string[]; rows: readonly (readonly (string | null)[])[]; rowCount: number }>;

// The notes of a scheme. warning is the text of the page on their lookup, such as a second lookup of the same name.
export type SchemeNotes = Readonly<{ notes: readonly Note[]; warning: string | null }>;

// The reads that a tool can use. src/client/read-client.ts and src/ui/chat/chat-ports.ts make them from a client that has
// get only.
export type ChatReads = Readonly<{
  findSchemes(text: string): Promise<ReadResult<FoundSchemes>>;
  getScheme(schemeId: number): Promise<ReadResult<Readonly<Record<string, unknown>>>>;
  // The question set as Core sent it. The tool parses it.
  getQuestionSet(schemeId: number, version: OpenScheme["version"]): Promise<ReadResult<unknown>>;
  loadRules(schemeId: number): Promise<ReadResult<SchemeRules>>;
  listEndorsements(schemeId: number): Promise<ReadResult<CountedRecords>>;
  // Every lookup of the account.
  listLookups(): Promise<ReadResult<readonly DataLookup[]>>;
  getLookupRows(lookupId: number, skip: number, size: number): Promise<ReadResult<LookupRows>>;
  listRatings(schemeId: number): Promise<ReadResult<readonly RatingEntry[]>>;
  // The rating as Core sent it. The tool parses it.
  getRating(ratingId: number): Promise<ReadResult<unknown>>;
  listInsurers(schemeId: number): Promise<ReadResult<readonly SchemeInsurer[]>>;
  listRiskGroups(schemeId: number): Promise<ReadResult<readonly RiskGroupRecord[]>>;
  loadNotes(schemeId: number): Promise<ReadResult<SchemeNotes>>;
}>;

// What a view action gave. refused: the page did not do it, and the text is a fixed text of code. The model gets it. line is the text
// for the person, when the two differ. what: a read or a view
// failed, as failure says.
export type Shown<T> = Readonly<{ ok: true; data: T }> | Readonly<{ ok: false; refused: string; line?: string }> | Readonly<{ ok: false; what: string; failure: ToolFailure }>;

// One rule, or two similar rules, of a comparison. It has ids and names only. differs names the parts with another value.
export type ComparedRule = Readonly<{ group: string; side?: string; status: string | null; recordType: string | null; ruleIds: readonly number[]; differs?: readonly string[] }>;
// The parts of the rules that the other side does not have. A similar rule looks at the same questions, with the same types of action, and
// differs in a value (reading RULE_PAIR). The split by the part that differs is absent for an insurer change, which does not give it.
// notPaired is not "no similar rule": pairRules puts each rule in one pair at most, so one rule can be similar to several.
type LacksParts = Readonly<{ similarRuleDiffers: Readonly<{ rules: number; conditionOnly?: number; actionOnly?: number; conditionAndAction?: number; other?: number }>; notPaired: number }>;
// The words of the page, "Only under X: 0", read as "X has no rule of its own". So the model gets one main count, and then its parts.
export type ComparisonCounts =
  | Readonly<{ sides: readonly Readonly<{ side: string; rulesThatTheOtherSideDoesNotHave: number; ofThese: LacksParts; equalRules: number }>[] }>
  | Readonly<{ rulesThatTheNewInsurerDoesNotHave: number; ofThese: LacksParts }>
  | Readonly<{ rulesThatTheRunOffTouches: number }>;
export type ComparedRules = Readonly<{ title: string; counts: ComparisonCounts; notes: readonly string[]; rows: readonly ComparedRule[] }>;

// The rules view after an action. total counts the rules that SchemeServe sent, and read those that Assist could read.
// shown counts the rules that the view shows with filters. Both are absent for an action that sets no filter.
export type RulesShown = Readonly<{
  total: number;
  read: number;
  shown?: number;
  // text is there only when the call set it.
  filters?: Omit<RulesViewState, "showRaw" | "text"> & { text?: string };
  // The search box has a text that the call did not set, such as a text of the person. The text stays in the page.
  ownText?: true;
  choices: Readonly<{ insurers: readonly Readonly<{ id: number; name: string }>[]; recordTypes: readonly string[]; statuses: readonly string[] }>;
  comparison?: ComparedRules;
}>;

// Each view request that only shows something. The rule test has its own tool.
export type RulesActionRequest = Exclude<ViewRequest, { kind: "test" | "not-understood" }>;

// The result of a rule test, with ids, counts, and reasons only. No value of the case is in it.
export type RuleTestShown = Readonly<{
  caseId: number;
  status: string | null;
  insurer: string | null;
  // The line of the view with the counts.
  coverage: string;
  refused: string | null;
  fired: readonly Readonly<{ ruleId: number; actions: readonly string[] }>[];
  notEvaluated: readonly Readonly<{ ruleId: number; reason: string }>[];
  notApplied: readonly Readonly<{ ruleId: number; reason: string }>[];
  // The fields that the person must answer on the Test tab before the test can go on.
  questions: readonly string[];
  notRead: readonly string[];
}>;

// A version of the question set: saved, published, or the id of an earlier published version.
export type VersionRef = "saved" | "published" | number;

export type VersionChange = Readonly<{ page: string; action: string; subject: string; text: string; values: readonly Readonly<{ label: string; before: string; after: string }>[] }>;
export type VersionsShown = Readonly<{
  changes: readonly VersionChange[];
  // The earlier published versions, or null when Assist could not read the list.
  earlier: readonly Readonly<{ id: number; publishedAt: string }>[] | null;
}>;

// The counts of a list. The rows stay in the page. total is the count that SchemeServe reported.
export type ListShown = Readonly<{ shown: number; total: number; notReadable: number }>;

// The counts of the search over the page, for each kind of result (slice 19 Task 30). more is true when SchemeServe has more
// matches than the page read. "failed" is a search that failed, which is not the same as no match.
export const FOUND_KINDS = ["scheme", "case", "record", "client", "agent"] as const;
export type FoundCounts = Readonly<Partial<Record<(typeof FOUND_KINDS)[number], Readonly<{ found: number; more: boolean }> | "failed">>>;

// The panels that a tool can open. Each one is a control of the page.
export const PANELS = ["export", "import", "build", "submission", "endorsements", "case", "answer-sets"] as const;
export type Panel = (typeof PANELS)[number];
// The panels of the page that a tool opens. The specification and the export tables each have a tool, so open_panel does not offer them.
export type PagePanel = Panel | "specification" | "tables";

// The view actions that a tool can use. The UI gives them (src/ui/chat/tool-handlers.ts). They write nothing.
// open: it waits for the person. saved: its save is done. held: SchemeServe accepted the write, and the record then had another status. not-saved: the save failed, or its end is not known. closed: another
// proposal or another open took its place.
// message is the number of the message of the person where its request starts, from 1. changes has the names of its changes.
export type ChatProposal = Readonly<{ number: number; state: "open" | "saved" | "held" | "not-saved" | "closed"; message?: number; changes?: readonly string[] }>;

export type SentCheck = (sent: Readonly<Record<string, unknown>>) => string | undefined;

export type ChatViews = Readonly<{
  // True when the view opened the scheme. "saved" when it has no published set, so its Saved version opened.
  openScheme(scheme: OpenScheme): Promise<boolean | "saved">;
  showRules(request: RulesActionRequest): Promise<Shown<RulesShown>>;
  testRules(choices: Omit<TestRequest, "kind" | "caseId">): Promise<Shown<RuleTestShown>>;
  compareVersions(from: VersionRef, to: VersionRef): Promise<Shown<VersionsShown>>;
  listCases(request: ListSchemeCasesRequest): Promise<Shown<ListShown>>;
  // The search opens over the page, and the person picks a result.
  findCases(text: string): Promise<Shown<FoundCounts>>;
  // The case and its scheme open in the page. The person must still share the case.
  openCase(caseId: number): Promise<Shown<{ schemeId: number }>>;
  openPanel(panel: PagePanel): Promise<Shown<{ panel: PagePanel }>>;
  // Start the scheme edit with these messages of the person, and open its proposal. It writes nothing to SchemeServe.
  // answered is the question of the chat that the last message answers.
  // check reads the finished request of the scheme edit, without the context of the scheme. A text says why it must not go out.
  proposeScheme(words: readonly string[], answered?: string, check?: SentCheck): Promise<Shown<SchemeProposed>>;
  // Open "Report a problem" with a draft of the words. kept is true when the words of the person stayed in place of the draft.
  openReport(draft: ReportWords): Promise<Shown<{ kept: boolean }>>;
  // Open "Give feedback".
  openFeedback(): Promise<Shown<Readonly<Record<string, never>>>>;
  // Open the proposal of the status picker. It writes nothing to SchemeServe.
  proposeStatus(wanted: StatusWanted): Promise<Shown<StatusProposed>>;
  // Start the mapping of the submission in the page with the model. It returns before the end.
  mapSubmission(): Promise<Shown<Readonly<Record<string, never>>>>;
  // Show the quote of the page, or open the form for a new one. It writes nothing to SchemeServe.
  // asked is false when the person did not ask for a quote. The page then opens no new form.
  proposeQuote(asked: boolean): Promise<Shown<QuoteShown>>;
  // Open the note editor of an item with a draft. It saves nothing.
  openNote(draft: NoteDraft): Promise<Shown<NoteOpened>>;
}>;

// item is an item of the record, and name is its name. text is the draft of the model.
export type NoteDraft = Readonly<{ schemeId: number; item: NoteItem; name: string; text: string }>;
// waits: the editor has a text of the person that is not saved, so the page asks the person first. extends: the item has a note, and
// the draft goes below its text. canSave is false in a session that cannot write.
export type NoteOpened = Readonly<{ waits: boolean; extends: boolean; canSave: boolean }>;

// The quote of the page, with counts only. opened: this call opened the form. form: no submission is there. held: the chat started the load, and no check runs before the person presses a button for it. waits: a proposal waits
// for Confirm. confirmed: the person confirmed it.
export type QuoteShown = Readonly<{
  opened: boolean;
  form: boolean;
  stage: SubmissionData["stage"];
  openDecisions: number;
  openFacts: number;
  issues: number;
  check: "checking" | "valid" | "invalid" | "not-checked" | "stale";
  held: boolean;
  waits: boolean;
  confirmed: boolean;
}>;

// Without caseId, the change is for the open case. words are the messages of the person that name the change, for the proposal.
// message is the number of the first one, from 1. answered is the question of the chat that the last message answers.
export type StatusWanted = Readonly<{ status: TargetStatus; caseId?: number; words: readonly string[]; message: number; answered?: string }>;
// warnings counts the warnings that the proposal shows at the start. The names of them can tell what the record holds, so the
// tool does not get them.
export type StatusProposed = Readonly<{ proposal: number; warnings: number; blocked: boolean }>;

// The proposal of a scheme edit. changes has a short name of each change of the request, in order. n is the place of the open change: the proposal
// holds this one only. blocked is true when an issue blocks its
// Confirm. canConfirm is false in a session that cannot write. notNamed has the title of each page that gets a new question, and that
// the words of the person do not name.
// decidesNotes: a note of the scheme cannot move with a new system id, so Confirm waits for a decision of the person.
export type SchemeProposed = Readonly<{ proposal: number; n: number; changes: readonly string[]; blocked: boolean; canConfirm: boolean; notNamed?: readonly string[]; decidesNotes?: true }>;

// plainText gives the text of an HTML text. The browser gives it, because this folder has no DOM.
// work is for a tool that takes some time: a clock, a pause that gives the control back to the page, and stopped, which is
// true when nobody needs the result. today is the local date as yyyy-MM-dd.
// log gives the session log of the page at this moment. It holds no text of a person or a record (domain/session-log/log.ts).
export type ChatPorts = Readonly<{ reads: ChatReads; views: ChatViews; plainText: (html: string) => string; work: Readonly<OutcomeControl & { today(): string }>; log: () => SessionLogView }>;

// The open case, as the page has it in memory (useOpenCase). A part that Assist did not read is null, and notRead says why.
// unnamed is the count of the answers that SchemeServe sent with no question name. Assist did not read them.
export type CaseData = Readonly<{
  openId: string;
  caseId: number;
  records: number;
  record: CaseRecord;
  history: ParsedHistory | null;
  referrals: Readonly<{ parsed: ParsedReferrals; reasons: ReferralReasons }> | null;
  answers: Readonly<{ ok: true; answers: readonly CaseAnswer[]; unnamed?: number }> | Readonly<{ ok: false; text: string }>;
  // detail is null when only the names of the client parsed. No tool gives the client. Code uses it to hide personal data.
  client: Readonly<{ kind: "read"; detail: ClientDetail | null }> | Readonly<{ kind: "not-read"; clientId: number | null }>;
  notRead: readonly string[];
}>;

// The submission of the page (useIngest). mapping and review are absent with no mapping by a model.
export type SubmissionData = Readonly<{
  submission: Submission;
  // cleaning: the person makes a clean copy, and nothing is mapped yet (slice 13 Task 44).
  stage: "cleaning" | "loading" | "mapping" | "failed" | "ready";
  mapping?: Mapping;
  review?: ReviewModel;
  decisions: readonly Decision[];
}>;

// What the chat knows when a call comes. environment is the environment of the session, never an argument of a call.
// scheme is the open scheme of the page. opening is the scheme that the page opens now, and scheme is then absent. openBlocked says why the chat must not open a scheme now, such as a proposal that
// waits for Confirm. It is a fixed text of code, for the person and the model.
// viewBlocked says why the chat must not change the view now, and writing says that the page writes to SchemeServe now. Each
// one is a fixed text too. No tool runs while writing is there.
// openId changes with each open and each clear of a scheme, so that a read of an earlier open is not used again.
// shares has the sources that the person shares now. When it is absent, the choices are those of the start.
// openingCase is the case that the page reads now. hide is true with "Hide personal data", and with no data choice.
export type ChatState = Readonly<{
  environment: EnvironmentName;
  scheme?: OpenScheme;
  opening?: OpenScheme;
  openBlocked?: string;
  viewBlocked?: string;
  writing?: string;
  openId?: number;
  shares?: Shares;
  openCase?: CaseData;
  openingCase?: number;
  submission?: SubmissionData;
  hide?: boolean;
  // Each message of the person in this conversation, in order, as the person wrote it.
  said?: readonly string[];
  // The place in said of the first message that belongs to the open scheme.
  saidFrom?: number;
  // The reply directly before the last message of the person, as the page showed it (conversationOf in said.ts).
  replied?: string;
  // The number of the proposal that a tool made for the last message of the person.
  proposed?: number;
  // The proposals that the chat made in this conversation, and what became of each one.
  proposals?: readonly ChatProposal[];
  // The number of the scheme proposal that waits for the person now.
  draft?: number;
  // The number of the status proposal that waits for the person now. A person can also open one with the status picker.
  openStatus?: number;
  // True while a quote proposal waits for the person.
  openQuote?: boolean;
}>;

// The personal data of a result, for "Hide personal data". complete is false when code cannot find all of it. Such a result
// does not go out with hidden data. data gives the values that get labels.
export type Personal = Readonly<{ complete: boolean; data?: PersonalData }>;

// text goes to the model. line is the one line that the person sees, as plain text.
// "refused": code did not accept the call. "failed": the call was good, but a read or a view failed.
export type ToolResult = Readonly<
  | { state: "done"; text: string; line: string; personal?: Personal }
  | { state: "refused"; text: string; line: string }
  | { state: "failed"; text: string; line: string; failure: ToolFailure }
>;

export type ParsedArgs<Args> = { ok: true; args: Args } | { ok: false; issues: ParseIssue[] };

// One chat tool. No class exists for a write, and no port has a write.
// The members are methods, so that a list can hold tools with different arguments. Only runCall calls run, with the
// arguments that parse of the same tool gave.
export type ChatTool<Args> = {
  readonly name: string;
  readonly class: "read" | "view" | "work" | "propose" | "generate";
  // The tool runs only while the person shares this source, and each one of alsoNeeds. runCall checks it. The result goes out
  // of the history when one of them goes off. A tool that gives only fixed texts and fixed fields of code has no source.
  readonly source?: SourceName;
  readonly alsoNeeds?: readonly SourceName[];
  // What the model must offer to the person first when the source is off: the way to do it in the page.
  readonly byHand?: string;
  // True when an argument goes into the address of a request, which SchemeServe keeps in its log. With "Hide personal data", such
  // a call never runs with a hidden value (useChat.ts).
  readonly inAddress?: true;
  // For the model.
  readonly description: string;
  // For the person.
  readonly help: string;
  readonly schema: JsonSchema;
  // Strict: an extra argument, a missing argument, or a wrong type gives an issue. An issue never holds model text.
  parse(value: unknown): ParsedArgs<Args>;
  // An empty text when the tool can run now. Otherwise the reason, for the person and the model.
  blocked(state: ChatState): string;
  run(args: Args, state: ChatState, ports: ChatPorts): Promise<ToolResult>;
};

export type AnyChatTool = ChatTool<unknown>;

// The arguments as an object with no other key than keys. The issue names the keys that the tool takes.
export function readArgs(value: unknown, keys: readonly string[]): { ok: true; fields: Record<string, unknown> } | { ok: false; issues: ParseIssue[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
  }
  if (Object.keys(value).some((key) => !keys.includes(key))) {
    return { ok: false, issues: [{ path: "$", message: keys.length === 0 ? "expected no argument" : `expected only ${keys.join(", ")}` }] };
  }
  return { ok: true, fields: value as Record<string, unknown> };
}

// A whole number that is not negative, or undefined. GLM 5.3 sometimes sends a number as text (E6), so "123" is 123.
// Digits only, with no sign, space, point, or zero in front. Each other type is refused.
export function wholeNumber(value: unknown): number | undefined {
  if (typeof value === "string") return /^(?:0|[1-9][0-9]{0,14})$/.test(value) ? Number(value) : undefined;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
