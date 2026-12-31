import { checkCaseRequest, LIST_STATUSES, parseCaseRequest, type ListSchemeCasesRequest } from "../../case/case-request";
import { NO_RULE_CONTROL_SHORT } from "../../change/can-build";
import { dateWords } from "../../case/date-words";
import { CASE_DATE_TYPES, CASE_TYPES, type CaseDateType } from "../../case/statuses";
import type { ParseIssue } from "../../question-set/parse";
import { GROUP_BY_VALUES, SHOW_VALUES, type Show } from "../../rules/filter";
import { parseViewRequest, RULE_CHECK_IDS, type FilterRequest, type RuleCheckId } from "../../rules/view-request";
import { pageFrom } from "../index-text";
import { sourceText } from "../source-text";
import { FOUND_KINDS, PANELS, readArgs, wholeNumber, type ChatPorts, type ChatState, type ChatTool, type ComparisonCounts, type FoundCounts, type ListShown, type Panel, type ParsedArgs, type RulesActionRequest, type RulesShown, type Shown, type ToolResult } from "../tool";
import { CHECK_AFTER_ADD, failed, FROM_SCHEMA, idSchema, MAX_ID, needsScheme, onOpenScheme, optionalNumber, pastEnd, readLine, refused } from "./common";
import { ANY_INSURER_NOTE, NO_RULES } from "./rules";

// The tools that open a view or show a list (slice 13 Task 15). Each one calls the action of the control in the view, through
// the views port, and sets the same controls. So each control stays editable. A tool writes nothing.

// Why the page cannot change the view now. An empty text when it can.
export const viewBlocked = ({ viewBlocked: reason }: ChatState): string => reason ?? "";
const needsSchemeView = (state: ChatState): string => needsScheme(state) || viewBlocked(state);

// The result of a view action: the refusal of the page, the failure of a read, or what done makes of the data.
export function shownResult<T>(shown: Shown<T>, done: (data: T) => ToolResult): ToolResult {
  if (shown.ok) return done(shown.data);
  return "refused" in shown ? refused(shown.refused, shown.line ?? shown.refused) : failed(shown.what, shown.failure);
}

const NOT_OPENED = "The view did not open.";
const RULES_SOURCE = "the rules view of the page";
const OWN_TEXT = "The search box has a text that this call did not set, such as a text of the person. It can hide rules. You do not get the text. Tell the person about it when the count matters.";
const EDITABLE = "The page shows it beside the chat. The person can change what the view shows, and not the rules.";

const filterNote = (set: readonly string[]): string => `The filters that are set: ${set.join(", ")}. No other filter is set.`;

const SHOWS: Readonly<Record<Show, string>> = { on: "switched-on rules only", off: "switched-off rules only", both: "switched-on and the switched-off rules" };

// The filters of the rules view, from the view and not from the call. A record type, a status, and a text are data, so the note only names them.
function rulesFilterNote({ insurer, recordType, status, show, text }: NonNullable<RulesShown["filters"]>, ownText: boolean): string {
  const set = [
    ...(insurer === null ? [] : [`insurer ${insurer}${insurer === 0 ? " (any insurer)" : ""}`]),
    ...(recordType === null ? [] : ["record type"]),
    ...(status === null ? [] : ["status"]),
    ...(text ? ["search text"] : []),
  ];
  const none = ownText ? "No filter is set, except the text of the search box." : "No filter is set, so the view shows the rules of each insurer.";
  return `${set.length === 0 ? none : filterNote(set)} The view shows the ${SHOWS[show]}.${insurer ? ` It does not show the rules for "Any insurer". ${ANY_INSURER_NOTE}` : ""}`;
}

// The arguments with each number that the model gave as text as a number. Another value stays, so that the parser refuses it.
function withNumbers(fields: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, (keys.includes(key) ? wholeNumber(value) : undefined) ?? value]));
}

// The path of an issue of a request parser is the path of the argument.
const FILTER_KEYS = ["text", "insurer", "recordType", "status", "show", "groupBy"] as const;

export const showRules: ChatTool<FilterRequest> = {
  name: "show_rules",
  class: "view",
  source: "scheme",
  description:
    "Show the rules view of the open scheme to the person, and set its search and its filters. A field that you leave out keeps its value. null clears a filter. With no argument, it only opens the view. It gives the number of rules that the view shows, and the insurers, record types, and statuses that you can use. It does not give the rules: use read_rules or search_scheme for them.",
  help: "Opens the rules view, and sets its search and its filters.",
  schema: {
    type: "object",
    properties: {
      text: { type: ["string", "null"], description: "The search text of the view." },
      insurer: { type: ["integer", "null"], minimum: 0, maximum: MAX_ID, description: "An insurer id of the scheme. 0 shows the rules for any insurer." },
      recordType: { type: ["string", "null"], description: "A record type that a rule uses, with the same case." },
      status: { type: ["string", "null"], description: "A status that a rule uses, with the same case." },
      show: { type: "string", enum: [...SHOW_VALUES], description: "The switched-on rules, the switched-off rules, or both." },
      groupBy: { type: "string", enum: [...GROUP_BY_VALUES] },
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, FILTER_KEYS);
    if (!read.ok) return read;
    if (Object.keys(read.fields).length === 0) return { ok: true, args: { kind: "filter" } };
    const parsed = parseViewRequest({ ...withNumbers(read.fields, ["insurer"]), kind: "filter" });
    return parsed.ok ? { ok: true, args: parsed.request as FilterRequest } : parsed;
  },
  blocked: needsSchemeView,
  run: onOpenScheme(NOT_OPENED, async (request, { environment, scheme }, { views }) =>
    shownResult(await views.showRules(request), ({ total, read, shown = 0, filters, ownText, choices }) => ({
      state: "done",
      text: sourceText({
        source: RULES_SOURCE,
        environment,
        scheme,
        note: [
          `The view shows ${shown} of ${total} rules. ${EDITABLE} You get the count, and not the rules.`,
          ...(filters ? [rulesFilterNote(filters, ownText === true)] : []),
          ...(read < total ? [`Assist could not read ${total - read} ${total - read === 1 ? "rule" : "rules"}, so the view does not show ${total - read === 1 ? "it" : "them"}.`] : []),
          ...(ownText ? [OWN_TEXT] : []),
          ...(total === 0 ? [NO_RULES] : []),
          NO_RULE_CONTROL_SHORT,
        ].join(" "),
        data: { shown, total, filters, choices },
      }),
      line: `The rules view shows ${shown} of ${total} rules`,
    })),
  ),
};

// A view action with no data of its own.
function openedText(state: ChatState, note: string): string {
  return sourceText({ source: "the page of Assist", environment: state.environment, scheme: state.scheme, note, data: {} });
}

export const showRule: ChatTool<{ ruleId: number }> = {
  name: "show_rule",
  class: "view",
  source: "scheme",
  description: "Open one rule in the rules view for the person, by its id. Use read_rules to read a rule yourself.",
  help: "Opens one rule in the rules view.",
  schema: { type: "object", properties: { ruleId: idSchema("The id of a rule of the open scheme.") }, required: ["ruleId"], additionalProperties: false },
  parse(value) {
    const { issues, ids } = idArgs(value, ["ruleId"]);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { ruleId: ids.ruleId } };
  },
  blocked: needsSchemeView,
  run: onOpenScheme(NOT_OPENED, async ({ ruleId }, state, { views }) =>
    shownResult(await views.showRules({ kind: "open-rule", ruleId }), () => ({ state: "done", text: openedText(state, `The page shows the rule ${ruleId} in the rules view. ${NO_RULE_CONTROL_SHORT}`), line: `Opened rule ${ruleId} in the rules view` })),
  ),
};

export const showWarnings: ChatTool<{ checkId?: RuleCheckId }> = {
  name: "show_warnings",
  class: "view",
  source: "scheme",
  description: "Open the warnings on the rules of the open scheme for the person. With checkId, it opens the findings of that check. Use read_checks to read the results yourself.",
  help: "Opens the warnings on the rules.",
  schema: { type: "object", properties: { checkId: { type: "string", enum: [...RULE_CHECK_IDS], description: "The id of one rule check." } }, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, ["checkId"]);
    if (!read.ok) return read;
    const parsed = parseViewRequest({ ...read.fields, kind: "open-warnings" });
    if (!parsed.ok) return parsed;
    return { ok: true, args: parsed.request.kind === "open-warnings" && parsed.request.checkId !== undefined ? { checkId: parsed.request.checkId } : {} };
  },
  blocked: needsSchemeView,
  run: onOpenScheme(NOT_OPENED, async ({ checkId }, state, { views }) =>
    shownResult(await views.showRules({ kind: "open-warnings", ...(checkId === undefined ? {} : { checkId }) }), () => ({ state: "done", text: openedText(state, `${checkId === undefined ? "No check is chosen, so the page shows the warnings of each check." : `The page shows the findings of the check ${checkId}.`} Use read_checks for the findings.`), line: "Opened the warnings of the rules" })),
  ),
};

// The arguments of a tool that takes whole numbers from 1. Each key of ids must be there. from is the place in the result.
function idArgs<Key extends string>(value: unknown, keys: readonly Key[], also: readonly string[] = []): { issues: ParseIssue[]; fields: Record<string, unknown>; ids: Record<Key, number> } {
  const ids = {} as Record<Key, number>;
  const read = readArgs(value, [...keys, ...also]);
  if (!read.ok) return { issues: read.issues, fields: {}, ids };
  const issues: ParseIssue[] = [];
  for (const key of keys) {
    const id = Object.hasOwn(read.fields, key) ? optionalNumber(read.fields, key, issues) : undefined;
    if (id !== undefined) ids[key] = id;
    else if (!Object.hasOwn(read.fields, key)) issues.push({ path: `$.${key}`, message: `expected an integer from 1 to ${MAX_ID}` });
  }
  return { issues, fields: read.fields, ids };
}

type ComparisonArgs = Readonly<{ request: RulesActionRequest; from: number }>;

const COMPARISON_NOTE = `${EDITABLE} The comparison changes nothing on the scheme. counts is about the rules that the comparison read, also on other pages. A row does not have the values. Read a rule by its id before you say what it does.`;
const LEFT_OUT = "notes says which rules it left out.";
// See insurerChange in domain/rules/insurer-change.ts (readings INSURER_ADD and COMPARE_READS_ON_RULES).
const ADD_LEAVES_OUT = 'The list leaves out a rule that has an equal rule under the new insurer or for "Any insurer". It reads only the rules that are on, so the new insurer can have an equal rule that is off.';

// The pairs come from pairRules in domain/rules/compare.ts (reading RULE_PAIR).
const pairsNote = (whichId: string): string =>
  `A row with two ids has two similar rules: they look at the same questions and have the same types of action, but they are not the same rule. ${whichId} Each rule is in one pair at most. A rule that is not paired can also look at the same questions as a rule of the other side.`;

function countsNote(counts: ComparisonCounts): string {
  if ("rulesThatTheRunOffTouches" in counts) return LEFT_OUT;
  if ("rulesThatTheNewInsurerDoesNotHave" in counts) return `${ADD_LEAVES_OUT} ${pairsNote("The second id is of the new insurer.")}`;
  return `${LEFT_OUT} ${pairsNote("The first id is of the first side in counts.")}`;
}

function comparisonResult(shown: Shown<RulesShown>, from: number, { environment, scheme }: ChatState, note: string): ToolResult {
  return shownResult(shown, ({ comparison }) => {
    if (!comparison) return failed(NOT_OPENED, { kind: "not-opened" });
    const { title, counts, notes, rows } = comparison;
    const page = pageFrom(rows, from, "row");
    if (!page) return pastEnd(rows.length);
    return {
      state: "done",
      text: sourceText({ source: RULES_SOURCE, environment, scheme, note: `Rows: ${page.note} ${COMPARISON_NOTE} ${countsNote(counts)}${note}`, data: { title, counts, notes, rows: page.items } }),
      line: `Compared the rules. ${readLine(page, "row")}`,
    };
  });
}

const comparisonRun = onOpenScheme(NOT_OPENED, async ({ request, from }: ComparisonArgs, state, { views }) => {
  const isCompare = request.kind === "compare-insurers";
  const tests = isCompare ? " read_rules counts what the rules of each insurer test." : "";
  const covers = isCompare ? ' An equal rule for "Any insurer" can cover a rule that counts gives as missing on the other side.' : "";
  return comparisonResult(await views.showRules(request), from, state, `${tests} The rows do not have the rules for "Any insurer". ${ANY_INSURER_NOTE}${covers}`);
});

// from is one of the numbers of idArgs, but the person need not give it.
function fromOf(fields: Record<string, unknown>, issues: ParseIssue[]): number {
  return optionalNumber(fields, "from", issues) ?? 1;
}

export const compareInsurers: ChatTool<ComparisonArgs> = {
  name: "compare_insurers",
  class: "view",
  source: "scheme",
  description: "Compare the switched-on rules of two insurers of the open scheme, and show the comparison to the person. It counts the equal rules and the rules that the other insurer does not have, and it names the similar rules that differ. show_rules gives the insurer ids.",
  help: "Compares the rules of two insurers in the rules view.",
  schema: {
    type: "object",
    properties: { left: idSchema("The id of the first insurer."), right: idSchema("The id of the second insurer."), from: FROM_SCHEMA },
    required: ["left", "right"],
    additionalProperties: false,
  },
  parse(value) {
    const { issues, fields, ids } = idArgs(value, ["left", "right"], ["from"]);
    const from = fromOf(fields, issues);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { request: { kind: "compare-insurers", ...ids }, from } };
  },
  blocked: needsSchemeView,
  run: comparisonRun,
};

export const showInsurerChange: ChatTool<ComparisonArgs> = {
  name: "show_insurer_change",
  class: "view",
  source: "scheme",
  description: "Show which rules a change of the insurers of the open scheme touches. run-off lists the rules of an insurer that leaves. add lists the rules of an insurer that a new insurer does not have. It changes nothing.",
  help: "Lists the rules that a change of an insurer touches.",
  schema: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["run-off", "add"] },
      insurer: idSchema("The id of the insurer that leaves, or whose rules the new insurer takes."),
      newInsurer: idSchema("The id of the new insurer. Give it with the mode add only."),
      from: FROM_SCHEMA,
    },
    required: ["mode", "insurer"],
    additionalProperties: false,
  },
  parse(value) {
    const isAdd = typeof value === "object" && value !== null && (value as { mode?: unknown }).mode === "add";
    const { issues, fields, ids } = idArgs(value, isAdd ? (["insurer", "newInsurer"] as const) : (["insurer"] as const), ["mode", "from"]);
    if (issues.length === 0 && !isAdd && fields.mode !== "run-off") issues.push({ path: "$.mode", message: "expected one of run-off, add" });
    const from = fromOf(fields, issues);
    if (issues.length > 0) return { ok: false, issues };
    const { insurer, newInsurer } = ids as { insurer: number; newInsurer?: number };
    return { ok: true, args: { request: newInsurer === undefined ? { kind: "insurer-change", mode: "run-off", from: insurer } : { kind: "insurer-change", mode: "add", from: insurer, to: newInsurer }, from } };
  },
  blocked: needsSchemeView,
  run: comparisonRun,
};

export const compareSchemes: ChatTool<{ schemeId: number; from: number }> = {
  name: "compare_schemes",
  class: "view",
  source: "scheme",
  inAddress: true,
  description: "Compare the rules of the open scheme with the rules of another scheme of the same environment, and show the comparison to the person. Take the id of the other scheme from find_scheme or from the person.",
  help: "Compares the rules of the open scheme with the rules of another scheme.",
  schema: { type: "object", properties: { schemeId: idSchema("The id of the other scheme."), from: FROM_SCHEMA }, required: ["schemeId"], additionalProperties: false },
  parse(value) {
    const { issues, fields, ids } = idArgs(value, ["schemeId"], ["from"]);
    const from = fromOf(fields, issues);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { ...ids, from } };
  },
  blocked: needsSchemeView,
  run: onOpenScheme(NOT_OPENED, async ({ schemeId, from }, state, { reads, views }) => {
    // The list of rules is empty for a scheme that the person cannot open, and also for an id with no scheme. So look first.
    const record = await reads.getScheme(schemeId);
    if (!record.ok && record.kind === "http" && (record.status === 404 || record.status === 403)) {
      return refused(`The environment ${state.environment} gives no scheme with this id to this person. Use find_scheme to find the id.`, `Found no scheme ${schemeId} on ${state.environment}`);
    }
    if (!record.ok) return failed("Assist could not read the other scheme.", record);
    return comparisonResult(await views.showRules({ kind: "compare-schemes", otherSchemeId: schemeId }), from, state, ` ${NO_RULES} The tools read the open scheme only, so you cannot read a rule of the other scheme.`);
  }),
};

// No switch of "Can see" covers a list of cases or clients, and a row has data of a client. So the model gets the counts only.
const LIST_NOTE = [
  "The person can see the rows, and you cannot. You get the counts only.",
  "To work on a case, the person must open the case from the list, or give you its case id for open_case. Tell the person so.",
  "Do not say that you cannot find a case.",
].join(" ");

const DATE_WORDS: Readonly<Record<CaseDateType, string>> = { CreatedDate: "created", ModifiedLastDate: "last modified", InceptionDate: "inception", RenewalDate: "renewal due" };

// The dates of a list in words, such as "created from 14 December 2026 to 20 December 2026". Undefined with no date.
function listDates({ dateType = "CreatedDate", from, to }: ListSchemeCasesRequest): string | undefined {
  if (from === undefined && to === undefined) return undefined;
  const range = [...(from === undefined ? [] : [`from ${dateWords(from)}`]), ...(to === undefined ? [] : [`${from === undefined ? "up to" : "to"} ${dateWords(to)}`])];
  return [DATE_WORDS[dateType], ...range].join(" ");
}

const countNote = ({ shown, total, notReadable }: ListShown, what: string): string =>
  `The page shows ${shown} of ${total} ${what}.${notReadable > 0 ? ` Assist could not read ${notReadable} more.` : ""}${shown + notReadable < total ? " The person can read more with a button of the list, or can set a filter." : ""} ${LIST_NOTE}`;

export const listCases: ChatTool<ListSchemeCasesRequest> = {
  name: "list_cases",
  class: "view",
  source: "scheme",
  inAddress: true,
  description:
    "Show the cases of the open scheme to the person, with the filters that you give. A call sets every filter: a filter that you leave out is off. You get the number of cases only. The person sees the rows and opens a case. Calculate from and to from the date of today, which you have. Both include the whole day. A week starts on Monday, so last week is the Monday to the Sunday before this week. Give to only when the person gives an end, such as a week, a month, or a day.",
  help: "Lists the cases of the open scheme in the page. The chat gets the number of cases only.",
  schema: {
    type: "object",
    properties: {
      statuses: { type: "array", items: { type: "string", enum: [...LIST_STATUSES] }, minItems: 1, uniqueItems: true },
      types: { type: "array", items: { type: "string", enum: [...CASE_TYPES] }, minItems: 1, uniqueItems: true },
      dateType: { type: "string", enum: [...CASE_DATE_TYPES], description: "The date that from and to look at. Without it, the created date." },
      from: { type: "string", description: "The first date, as YYYY-MM-DD." },
      to: { type: "string", description: "The last date, as YYYY-MM-DD." },
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["statuses", "types", "dateType", "from", "to"]);
    if (!read.ok) return read;
    const parsed = parseCaseRequest({ ...read.fields, kind: "list-scheme-cases" });
    return parsed.ok ? { ok: true, args: parsed.request as ListSchemeCasesRequest } : parsed;
  },
  blocked: needsSchemeView,
  run: onOpenScheme("Assist could not list the cases.", async (request, { environment, scheme }, { views }) => {
    const checked = checkCaseRequest(request, { environment, canWrite: false, accessGroup: undefined, schemeId: scheme.schemeId, caseId: null });
    if (!checked.ok) return refused(checked.request.reason, checked.request.reason);
    const { dateType, from, to } = request;
    const words = listDates(request);
    const { statuses = [], types = [] } = request;
    const set = [...(statuses.length > 0 ? [`status ${statuses.join(" or ")}`] : []), ...(types.length > 0 ? [`type ${types.join(" or ")}`] : []), ...(words === undefined ? [] : [words])];
    const dates = { ...(dateType === undefined ? {} : { dateType }), ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
    return shownResult(await views.listCases(request), (list) => ({
      state: "done",
      text: sourceText({
        source: "the case list of the open scheme",
        environment,
        scheme,
        note: [countNote(list, "case records"), set.length === 0 ? "No filter is set, so the list has the cases of each status, type, and date." : filterNote(set), ...(words === undefined ? [] : [`The list has the cases ${words}. Tell the person these dates.`])].join(" "),
        data: { shown: list.shown, total: list.total, ...(words === undefined ? {} : { dates }) },
      }),
      line: `Listed the cases of the scheme${words === undefined ? "" : `, ${words}`}: the page shows ${list.shown} of ${list.total}`,
    }));
  }),
};

const FIND_BY_HAND = 'First tell the person to use "Open or find" at the top. That search needs no source of the chat.';
const NO_NAMES = 'A name goes into the address of a request, which SchemeServe keeps in its log. "Hide personal data" is on, so the chat searches for a number only. The person can search for a name with "Open or find".';

const FOUND_WORDS = {
  scheme: "schemes",
  case: "cases with this case id",
  record: "cases with this case record id",
  client: "cases by client name",
  agent: "cases by agent name",
} as const;

// One line for the person and for the model. It has counts only.
function foundLine(counts: FoundCounts): string {
  return FOUND_KINDS.flatMap((kind) => {
    const count = counts[kind];
    if (count === undefined) return [];
    return [count === "failed" ? `${FOUND_WORDS[kind]}: the search failed` : `${FOUND_WORDS[kind]}: ${count.found}${count.more ? " or more" : ""}`];
  }).join(", ");
}

export const findCase: ChatTool<{ text: string }> = {
  name: "find_case",
  class: "view",
  source: "scheme",
  byHand: FIND_BY_HAND,
  inAddress: true,
  description:
    "Search for a case over the page for the person, by its case id, its case record id, a client name, or an agent name. You get the number of results only. The person sees the results, and picks one to open it. When the person gives a case id and wants the case open, use open_case.",
  help: "Searches the cases by case id, case record id, client name, or agent name, in \"Open or find\". A name goes into the address of a SchemeServe request. The chat gets the number of results only.",
  schema: { type: "object", properties: { text: { type: "string", description: "The id, the name, or a part of the name, as the person gave it." } }, required: ["text"], additionalProperties: false },
  parse(value): ParsedArgs<{ text: string }> {
    const id = wholeNumber((value as { text?: unknown } | null)?.text);
    const read = readArgs(id === undefined ? value : { ...(value as object), text: String(id) }, ["text"]);
    if (!read.ok) return read;
    // The URL encoder throws on half of a surrogate pair.
    if (typeof read.fields.text === "string" && /\p{Surrogate}/u.test(read.fields.text)) return { ok: false, issues: [{ path: "$.text", message: "expected a text of valid characters" }] };
    const parsed = parseCaseRequest({ ...read.fields, kind: "search-clients" });
    if (!parsed.ok) return parsed;
    return { ok: true, args: { text: parsed.request.kind === "search-clients" ? parsed.request.text.trim() : "" } };
  },
  blocked: viewBlocked,
  async run({ text }, { environment, hide }, { views }) {
    // Code cannot know if a name is that of a person, so no name goes out with hidden data.
    if (hide && !/^[0-9]+$/.test(text)) return refused(NO_NAMES, "The chat does not search for a name while \"Hide personal data\" is on.");
    return shownResult(await views.findCases(text), (counts) => ({
      state: "done",
      text: sourceText({
        source: "the search of the page",
        environment,
        note: `The search is open over the page, and it shows the results to the person. ${LIST_NOTE} A failed search is not a search with no result: the person can press "Try again" there.`,
        data: counts,
      }),
      line: `Searched for “${text}”: ${foundLine(counts)}`,
    }));
  },
};

export const TURN_ON = 'The person can turn on "Open case" in the "Can see" panel below the message box. You cannot turn it on.';

export const openCase: ChatTool<{ caseId: number }> = {
  name: "open_case",
  class: "view",
  source: "scheme",
  inAddress: true,
  description: "Open one case by its case id for the person. Its scheme opens too. Take the id from the person. You cannot read the case until the person turns on \"Open case\".",
  help: "Opens a case by its id. The chat cannot read it until you turn on the case.",
  schema: { type: "object", properties: { caseId: idSchema("The case id that the SchemeServe case screen shows.") }, required: ["caseId"], additionalProperties: false },
  parse(value) {
    const { issues, ids } = idArgs(value, ["caseId"]);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: ids };
  },
  blocked: () => "",
  async run({ caseId }, { environment, openCase: open, openBlocked, shares }: ChatState, { views }: ChatPorts) {
    const isShared = shares !== undefined && shares.case !== 0;
    const canRead = isShared && open?.caseId === caseId;
    const done = (): ToolResult => ({
      state: "done",
      text: sourceText({
        source: "the page of Assist",
        environment,
        note: canRead ? "The case is open in the page." : 'The case is open in the page, and you cannot read it yet. Ask the person to turn on "Open case" in the "Can see" panel below the message box. You cannot turn it on.',
        data: { caseId },
      }),
      line: `Opened case ${caseId}`,
    });
    if (canRead) return done();
    // With the case off, each id gets the same text. Another text for the id of the open case would say which case is open.
    if (openBlocked) return refused(open && !isShared ? `${openBlocked} ${TURN_ON}` : openBlocked, openBlocked);
    return shownResult(await views.openCase(caseId), done);
  },
};

const PANEL_NAMES: Readonly<Record<Panel, string>> = {
  export: "the export",
  import: "the import of a bundle",
  build: "the build from a source",
  submission: "the submission",
  endorsements: "the endorsement load",
  case: "the open case",
  "answer-sets": "the panel for answer sets",
};

const PANEL_NOTES: Partial<Record<Panel, string>> = {
  // POST /quote/{guid}:validate-all is a write in Core, because it stores the request. See CHECK_ROUTES in src/client/allowlist.ts.
  // The drop of the panel starts the load: onSubmission in ui/ingest/IngestColumn.tsx.
  submission: `The person adds the file or the text there. ${CHECK_AFTER_ADD}`,
  import: "The person chooses the files there. The person's Confirm writes the import.",
  endorsements: "The person chooses the file there. The person's Confirm writes the endorsements.",
  "answer-sets": 'The person chooses there and presses "Make". make_answer_sets gives the same sets to you.',
  case: 'You can read the case only while "Open case" is on in the "Can see" panel.',
};

export const openPanel: ChatTool<{ panel: Panel }> = {
  name: "open_panel",
  class: "view",
  source: "scheme",
  description:
    "Open a panel of the page for the person. With a scheme open: export, submission, endorsements (load endorsements from a file), and answer-sets (make sets of made-up answers). With no scheme open: import, for a bundle, and build, for a scheme from a source. With a case open: case.",
  help: "Opens a panel: the export, the import, the build, the submission, the endorsement load, the open case, or the answer sets.",
  schema: { type: "object", properties: { panel: { type: "string", enum: [...PANELS] } }, required: ["panel"], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, ["panel"]);
    if (!read.ok) return read;
    const panel = PANELS.find((name) => name === read.fields.panel);
    return panel ? { ok: true, args: { panel } } : { ok: false, issues: [{ path: "$.panel", message: `expected one of ${PANELS.join(", ")}` }] };
  },
  blocked: viewBlocked,
  async run({ panel }, { environment }, { views }) {
    return shownResult(await views.openPanel(panel), () => ({
      state: "done",
      text: sourceText({ source: "the page of Assist", environment, note: ["The page shows the panel. You cannot press a button of it.", PANEL_NOTES[panel]].filter(Boolean).join(" "), data: { panel } }),
      line: `Opened ${PANEL_NAMES[panel]}`,
    }));
  },
};
