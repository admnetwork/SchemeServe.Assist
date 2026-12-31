import type { ApiClient } from "../../client/api";
import type { ChatProposal, ChatViews, ComparedRule, ComparisonCounts, FoundCounts, ListShown, PagePanel, QuoteShown, RulesActionRequest, RulesShown, Shown, StatusProposed, VersionRef } from "../../domain/chat/tool";
import type { TargetStatus } from "../../domain/case/statuses";
import { safeLines } from "../../domain/chat/withheld";
import type { EnvironmentName } from "../../domain/environments";
import { recordText } from "../../domain/rule-test/case";
import type { RuleTestResult } from "../../domain/rule-test/run";
import { insurerLabel } from "../../domain/rules/insurer-label";
import { checkViewRequest, type ViewRequest } from "../../domain/rules/view-request";
import type { FindTab } from "../../jobs/case/find-view";
import { listFilters, type useCaseList } from "../../jobs/case/useCaseList";
import type { FindOutcome } from "../../jobs/find/search";
import type { Find } from "../../jobs/find/useFind";
import type { OpenCase } from "../../jobs/case/useOpenCase";
import type { ChatPick } from "../../jobs/case/useStatusChange";
import type { RulesComparison } from "../../jobs/rules/request-text";
import { rulesRequestContext, testChoices, viewRequestContext } from "../../jobs/rules/rules-request";
import { coverageLine } from "../../jobs/rules/test-text";
import type { RulesData, useRules } from "../../jobs/rules/useRules";
import type { useRulesRequest } from "../../jobs/rules/useRulesRequest";
import { defaultInsurer, type useRuleTest } from "../../jobs/rules/useRuleTest";
import type { Compared, useCompareVersions, VersionChoice } from "../../jobs/scheme/useCompareVersions";
import { PUBLISHED, SAVED } from "../../jobs/scheme/useCompareVersions";
import type { FromChat, Loop, OpenSchemeRef } from "../useLoop";
import type { useSchemeEdit } from "../../jobs/scheme/useSchemeEdit";
import { itemKey } from "../../domain/notes/note";
import type { NotesView } from "../notes/useNotes";
import type { FormActions } from "./useForms";

// The view actions of the chat tools (slice 13 Task 15). Each one calls the hook of the control in the view, so the chat has
// no second copy of a filter, a comparison, or a rule test. Nothing here sends a request by itself. The page gives the hooks,
// and the client that a hook gets here can only read.

// The page at this moment. Each hook result is that of the last render.
export type ChatPage = Readonly<{
  environment: EnvironmentName;
  // Why no tool can change the view now. Undefined when one can.
  blocked: () => string | undefined;
  // That the page writes to SchemeServe now. Undefined when it does not.
  writing: string | undefined;
  // The last open of the open scheme. Undefined while no scheme is open.
  scheme: OpenSchemeRef | undefined;
  openCase: OpenCase | undefined;
  view: Loop["view"]["kind"];
  rules: Pick<ReturnType<typeof useRules>, "data" | "open">;
  requests: Pick<ReturnType<typeof useRulesRequest>, "apply" | "showTest">;
  ruleTest: Pick<ReturnType<typeof useRuleTest>, "view" | "run">;
  versions: Pick<ReturnType<typeof useCompareVersions>, "schemeId" | "start" | "compare">;
  caseList: Pick<ReturnType<typeof useCaseList>, "state" | "show" | "datesReversed">;
  // Opens the search over the page, and gives its results. Undefined when a later search replaced it.
  findFor: (text: string, client: ApiClient) => ReturnType<Find["start"]>;
  // Closes the search when the chat opened it, before the chat shows another view. A search of the person stays.
  closeFind: () => void;
  // Each one shows its panel, and closes the search. False when a run keeps the view.
  showFind: (tab: FindTab) => boolean;
  showCompare: () => void;
  openCaseById: (caseId: number, client: ApiClient, signal: AbortSignal) => Promise<OpenCase | { failed: string } | undefined>;
  // The forms below the message box: "Report a problem" and "Give feedback". They change no view, so blocked does not stop them.
  forms: FormActions;
  // The notes of the open scheme, and if the session can save one (slice 13 Task 29).
  notes: Pick<NotesView, "schemeId" | "load" | "index" | "open"> | null;
  canSaveNotes: boolean;
  // The control of each panel. A text says why the page does not offer the panel now.
  panels: Readonly<Record<PagePanel, (() => void) | string>>;
  // The number of the proposal that waits for the person. Undefined when none does.
  draft: number | undefined;
  // The proposals that the chat made in this session.
  proposals: readonly ChatProposal[];
  // Why the page takes no scheme edit now. Undefined when it takes one.
  editBlocked: () => string | undefined;
  // The scheme edit of the page (slice 13 Task 16). It stops at the proposal.
  edit: ReturnType<typeof useSchemeEdit>["sendFromChat"];
  // The number of the status proposal that can still be confirmed.
  openStatus: number | undefined;
  // The pick of the status picker (slice 13 Task 17). It stops at the proposal. A text says why the session makes none.
  // Why the signed-in user cannot set the status (domain/case/status-access.ts). With no case, only the access group decides.
  statusRefusal: (status: TargetStatus, openCase?: OpenCase) => string | undefined;
  pickStatus: ((status: TargetStatus, pick: ChatPick) => StatusProposed | undefined) | string;
  // The submission panel (slice 13 Task 17). A text of map says why no mapping can start. quote is undefined with nothing open.
  submission: Readonly<{ map: (() => void) | string; startForm: () => void; quote: Omit<QuoteShown, "opened"> | undefined }>;
}>;

export const VIEW_TEXT = {
  noScheme: "The page shows no open scheme.",
  quoteNotAsked: "No quote is open, and the person did not ask for a quote. So the page opened no form. Ask the person if you must open it.",
  recordStops: "The case, as it is now, does not let this person set this status. The page shows the reason to the person. An administrator can set the status.",
  left: "The view changed during the call, so the tool stopped. Ask the person before you call it again.",
  sharing: "The source changed during the call, so the tool stopped. If you still need it, ask the person.",
  searchFailed: "Assist could not search. The page shows why, with a button to try again.",
  rulesFailed: "Assist could not read the rules. The page shows why.",
  otherCase: "The Test tab does not show the open case. Ask the person to read the case on that tab, then call the tool again.",
  noStatus: "The case has no status. Give the status of the test.",
  noVersion: "The scheme has no earlier published version with this id. Call the tool with no id to get the ids.",
  noVersions: "Assist could not read the list of earlier versions, so it cannot find the version with this id.",
  sessionEnded: "The session ended.",
  notesNotRead: "Assist did not get the notes of the scheme, so no note editor opened. The page shows the reason at the scheme, with a button to try again.",
  notesNoRows: "The data lookup of the notes has no rows, so Assist does not save a note, and no note editor opened. The page shows a warning at the scheme.",
  noteSaves: "The note editor saves a note now, so your draft did not open. Tell the person.",
  noteAsks: "The note editor waits for an answer of the person, so your draft did not open. Tell the person.",
} as const;

// The scheme edit gave a reason in place of a change.
const NO_PROPOSAL = {
  submission: "Assist made no proposal. The words are about a submission, so they have no change to the question set. The panel for a submission takes it.",
  quote: "Assist made no proposal. The words are about a quote, so they have no change to the question set. The panel for a submission also has the quote form.",
  case: "Assist made no proposal. The words are about a case, so they have no change to the question set.",
  other: "Assist made no proposal. The words have no change to the question set that Assist can build. If a part of the request is such a change, that part must be in a message of its own.",
} as const;

const refused = (reason: string) => ({ ok: false, refused: reason }) as const;
const notRead = (what: string) => ({ ok: false, what, failure: { kind: "not-read" } }) as const;
const SESSION_ENDED = { ok: false, what: VIEW_TEXT.sessionEnded, failure: { kind: "session-ended" } } as const;

const PAUSE_MS = 25;
// The longest wait for a panel, which reads nothing before it shows.
const PANEL_WAIT_MS = 1000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Wait until the page renders what find looks for. Undefined when goOn is false first. The page renders before the first look.
async function waitFor<T>(find: () => T | undefined, goOn: () => boolean): Promise<T | undefined> {
  await pause(0);
  for (;;) {
    const found = find();
    if (found !== undefined) return found;
    if (!goOn()) return undefined;
    await pause(PAUSE_MS);
  }
}

// A text of a record with a mark in the place of each secret that code finds.
const safe = (text: string): string => safeLines(text.split("\n")).lines.join("\n");

// The similar rules by the part that differs. The label of a difference is "Condition", or "Action" with the type (differenceWords in
// jobs/rules/request-text.ts).
function similarCounts(pairs: RulesComparison["pairs"]) {
  if (pairs.length === 0) return { rules: 0 };
  const counts = { conditionOnly: 0, actionOnly: 0, conditionAndAction: 0, other: 0 };
  for (const { differences } of pairs) {
    const condition = differences.some(({ label }) => label === "Condition");
    const action = differences.some(({ label }) => label.startsWith("Action "));
    counts[condition && action ? "conditionAndAction" : condition ? "conditionOnly" : action ? "actionOnly" : "other"] += 1;
  }
  const { other, ...split } = counts;
  // Equal rules are no pair, so pairRules gives no pair with another part.
  return { rules: pairs.length, ...split, ...(other > 0 ? { other } : {}) };
}

function comparisonCounts({ kind, equalCounts, sideNames, pairs, lists }: RulesComparison): ComparisonCounts {
  const listed = lists.reduce((sum, { count }) => sum + count, 0);
  if (kind === "run-off") return { rulesThatTheRunOffTouches: listed };
  if (kind === "add") {
    const similar = lists.flatMap(({ statuses }) => statuses.flatMap(({ lines }) => lines)).filter(({ similarRuleId }) => similarRuleId !== undefined).length;
    return { rulesThatTheNewInsurerDoesNotHave: listed, ofThese: { similarRuleDiffers: { rules: similar }, notPaired: listed - similar } };
  }
  const similarRuleDiffers = similarCounts(pairs);
  // The lists are in the order of the sides.
  const sides = (sideNames ?? []).map((side, at) => {
    const notPaired = lists[at]?.count ?? 0;
    return { side, rulesThatTheOtherSideDoesNotHave: pairs.length + notPaired, ofThese: { similarRuleDiffers, notPaired }, equalRules: equalCounts?.[at] ?? 0 };
  });
  return { sides };
}

// Each row has the group, so the texts are short.
const SIMILAR_GROUP = "Similar, not equal";
const LIST_GROUP = { compare: "Not paired", "run-off": "Touched by the run-off", add: "Not paired" } as const;

// A comparison of the page for the model: the counts, and rows of ids. The words of a rule stay in the page: read_rules gives a rule, with
// its secrets held back. The names of the groups are not those of the page (see ComparisonCounts).
export function comparedRules(comparison: RulesComparison): NonNullable<RulesShown["comparison"]> {
  const { kind, title, notes, sideNames, pairs, lists } = comparison;
  const pairRows = pairs.map((pair): ComparedRule => ({
    group: SIMILAR_GROUP,
    status: pair.status,
    recordType: pair.recordType,
    ruleIds: [pair.left.ruleId, pair.right.ruleId],
    differs: [...new Set(pair.differences.map(({ label }) => label))],
  }));
  const listRows = lists.flatMap(({ statuses }, at) =>
    statuses.flatMap(({ status, lines }) =>
      lines.map(({ ruleId, recordType, similarRuleId }): ComparedRule => {
        const side = sideNames?.[at];
        const rule = { status, recordType, ruleIds: similarRuleId === undefined ? [ruleId] : [ruleId, similarRuleId] };
        return { group: similarRuleId === undefined ? LIST_GROUP[kind] : SIMILAR_GROUP, ...(side === undefined ? {} : { side }), ...rule };
      }),
    ),
  );
  const listNotes = lists.flatMap(({ note }) => (note === null ? [] : [note]));
  return { title, counts: comparisonCounts(comparison), notes: [...notes, ...listNotes], rows: [...pairRows, ...listRows] };
}

function comparedVersions({ plain }: Compared) {
  return plain.groups.flatMap(({ page, items }) =>
    items.map(({ action, subject, text, details, rows }) => ({
      page,
      action,
      subject: safe(subject),
      text: safe([text, ...details].join("\n")),
      values: rows.map(({ label, before, after }) => ({ label, before: safe(before), after: safe(after) })),
    })),
  );
}

// client is the read-only client of the usage job. isCurrent is false after the turn ended. used has the sources with personal
// data that the conversation used.
export function chatViews(page: () => ChatPage, client: ApiClient, signal: AbortSignal, isCurrent: () => boolean, used: () => FromChat["used"]): Omit<ChatViews, "openScheme"> {
  // Open the rules view of the open scheme. The data is that of the view that shows then.
  async function openRules(): Promise<Shown<RulesData>> {
    const { scheme, blocked, rules, view } = page();
    const reason = blocked();
    if (reason !== undefined) return refused(reason);
    if (!scheme) return refused(VIEW_TEXT.noScheme);
    const shown = () => (page().view === "rules" && page().rules.data?.scheme.openId === scheme.openId ? page().rules.data : undefined);
    const now = view === "rules" ? shown() : undefined;
    if (now) return { ok: true, data: now };
    if (!(await rules.open(scheme, { client, quiet: true }))) {
      await pause(0);
      return isCurrent() && page().view === "failed" ? notRead(VIEW_TEXT.rulesFailed) : refused(VIEW_TEXT.left);
    }
    // The view shows the rules at once, and the data comes with the same render.
    const data = await waitFor(shown, () => isCurrent() && (page().view === "rules" || page().view === "running"));
    if (!data) return refused(VIEW_TEXT.left);
    return { ok: true, data };
  }

  // The refusal of the check that a request in words has too. The model names the other scheme, and the tool found it.
  function refusalOf(data: RulesData, request: ViewRequest): string | undefined {
    const context = viewRequestContext(data, rulesRequestContext(data), "");
    const checked = checkViewRequest(request, { ...context, otherSchemeIds: request.kind === "compare-schemes" ? [request.otherSchemeId] : [] });
    return checked.ok ? undefined : checked.request.reason;
  }

  const stillShows = (data: RulesData) => () => isCurrent() && page().view === "rules" && page().rules.data?.scheme.openId === data.scheme.openId;

  async function showRules(request: RulesActionRequest): Promise<Shown<RulesShown>> {
    const opened = await openRules();
    if (!opened.ok) return opened;
    const { data } = opened;
    const reason = refusalOf(data, request);
    if (reason !== undefined) return refused(reason);
    const applied = await page().requests.apply(data, request, stillShows(data), () => client, true);
    if (applied.kind === "ended") return SESSION_ENDED;
    if (applied.kind === "dropped") return refused(VIEW_TEXT.left);
    if (applied.kind === "failed") return notRead(applied.reply);
    const { insurers, recordTypes, statuses } = rulesRequestContext(data);
    const { view, comparison } = applied;
    const { showRaw: _showRaw, text, ...filters } = view?.state ?? { showRaw: false, text: "" };
    // The person can type a name in the search box, so the model gets only a text that its own call set.
    const isOwn = request.kind === "filter" && request.text !== undefined;
    return {
      ok: true,
      data: {
        total: data.total,
        read: data.rules.length,
        choices: { insurers, recordTypes, statuses },
        ...(view ? { shown: view.count, filters: { ...filters, ...(isOwn ? { text } : {}) } as RulesShown["filters"], ...(isOwn || text === "" ? {} : { ownText: true as const }) } : {}),
        ...(comparison ? { comparison: comparedRules(comparison) } : {}),
      },
    };
  }

  const testRules: ChatViews["testRules"] = async (choices) => {
    const { openCase } = page();
    if (!openCase) return refused(VIEW_TEXT.left);
    const opened = await openRules();
    if (!opened.ok) return opened;
    const { data } = opened;
    const request = { kind: "test", caseId: openCase.caseId, ...choices } as const;
    const reason = refusalOf(data, request);
    if (reason !== undefined) return refused(reason);
    page().requests.showTest();
    const shows = stillShows(data);
    const inTime = isCurrentFor(PANEL_WAIT_MS, isCurrent);
    // The test reads the open case by itself while the rules view shows (useRuleTest).
    const view = await waitFor(
      () => {
        const now = page().ruleTest.view;
        return (now.kind === "loaded" && now.openId === openCase.openId) || (now.kind === "failed" && now.caseId === openCase.caseId) ? now : undefined;
      },
      // The test does not read the case again when the person gave a wrong case id on the tab, so that view stays.
      () => shows() && page().openCase?.openId === openCase.openId && (page().ruleTest.view.kind === "reading" || inTime()),
    );
    if (!view) return refused(shows() ? VIEW_TEXT.otherCase : VIEW_TEXT.left);
    if (view.kind === "failed") return notRead(view.text);
    if (view.kind !== "loaded") return refused(VIEW_TEXT.left);
    // A choice that the call does not give is that of the case, and not that of an earlier test.
    const start = { status: recordText(openCase.record, "Status"), insurerId: defaultInsurer(view.matrixInsurers), includeSwitchedOff: false, includeRuleId: null };
    const used = { ...start, ...testChoices(request) };
    if (used.status === null) return refused(VIEW_TEXT.noStatus);
    const result = page().ruleTest.run(data, used);
    if (!result) return refused(VIEW_TEXT.left);
    return {
      ok: true,
      data: {
        caseId: openCase.caseId,
        status: used.status,
        insurer: used.insurerId === null ? null : insurerLabel(used.insurerId, data.insurerNames),
        ...testedRules(result),
        notRead: view.notRead,
      },
    };
  };

  const compareVersions: ChatViews["compareVersions"] = async (from, to) => {
    const { scheme, blocked, versions, showCompare } = page();
    const reason = blocked();
    if (reason !== undefined) return refused(reason);
    if (!scheme) return refused(VIEW_TEXT.noScheme);
    const { schemeId } = scheme;
    const keyOf = (version: VersionRef) => (typeof version === "number" ? `history:${version}` : version);
    const started = versions.start(schemeId, client, { from: keyOf(from), to: keyOf(to) });
    showCompare();
    const list = await started;
    if (!list || list.status === "reading") return refused(VIEW_TEXT.left);
    const choiceOf = (version: VersionRef): VersionChoice | undefined => {
      if (version === "saved") return SAVED;
      if (version === "published") return PUBLISHED;
      const found = list.status === "read" ? list.published.find(({ questionSetId }) => questionSetId === version) : undefined;
      return found && { kind: "history", version: found };
    };
    const [first, second] = [choiceOf(from), choiceOf(to)];
    if (!first || !second) return list.status === "failed" ? notRead(VIEW_TEXT.noVersions) : refused(VIEW_TEXT.noVersion);
    const shows = () => isCurrent() && page().view === "compare" && page().versions.schemeId === schemeId;
    const compare = await waitFor(() => (shows() ? page().versions.compare : undefined), isCurrentFor(PANEL_WAIT_MS, isCurrent));
    const state = await compare?.(first, second, client);
    if (!state || state.status === "idle" || state.status === "reading") return refused(VIEW_TEXT.left);
    if (state.status === "failed") return notRead(state.reason);
    // The label of a version has the user name of a person, so the model gets the id and the date only.
    const earlier = list.status === "read" ? list.published.map(({ questionSetId, createdAt }) => ({ id: questionSetId, publishedAt: createdAt })) : null;
    return { ok: true, data: { changes: comparedVersions(state), earlier } };
  };

  function openFind(tab: FindTab): boolean {
    const { showFind } = page();
    return showFind(tab);
  }

  const listCases: ChatViews["listCases"] = async (request) => {
    const reason = page().blocked();
    if (reason !== undefined) return refused(reason);
    if (!page().scheme) return refused(VIEW_TEXT.noScheme);
    if (!openFind("scheme")) return refused(VIEW_TEXT.left);
    await page().caseList.show(listFilters(request), client);
    // The person can change a filter during the read.
    const state = await waitFor(
      () => {
        const now = page().caseList.state;
        return now.kind === "listed" || now.kind === "failed" ? now : undefined;
      },
      () => isCurrent() && page().view === "find" && !page().caseList.datesReversed,
    );
    if (!state) return refused(VIEW_TEXT.left);
    return state.kind === "failed" ? notRead(state.text) : counts(state.rows.length, state.total, state.problems);
  };

  // The same search as "Open or find" (slice 19 Task 30). A reply that the person or another search replaced gives no counts.
  const findCases: ChatViews["findCases"] = async (text) => {
    const reason = page().blocked();
    if (reason !== undefined) return refused(reason);
    const results = await page().findFor(text, client);
    if (!results || !isCurrent()) return refused(VIEW_TEXT.left);
    const groups = Object.entries(results) as [keyof FoundCounts, FindOutcome][];
    if (groups.every(([, { kind }]) => kind === "failed")) return notRead(VIEW_TEXT.searchFailed);
    return {
      ok: true,
      data: Object.fromEntries(groups.map(([kind, group]) => [kind, group.kind === "listed" ? { found: group.schemes.length + group.cases.length, more: group.more } : "failed"])) as FoundCounts,
    };
  };

  const openCase: ChatViews["openCase"] = async (caseId) => {
    const { openCaseById } = page();
    const result = await openCaseById(caseId, client, signal);
    await pause(0);
    if (!result) return refused(VIEW_TEXT.left);
    return "failed" in result ? notRead(result.failed) : { ok: true, data: { schemeId: result.record.schemeId } };
  };

  const openPanel: ChatViews["openPanel"] = async (panel) => {
    const reason = page().blocked();
    if (reason !== undefined) return refused(reason);
    const { panels } = page();
    const control = panels[panel];
    if (typeof control === "string") return refused(control);
    control();
    const shown = await waitFor(() => (page().view === VIEW_OF[panel] ? true : undefined), isCurrentFor(PANEL_WAIT_MS, isCurrent));
    return shown ? { ok: true, data: { panel } } : refused(VIEW_TEXT.left);
  };

  const mapSubmission: ChatViews["mapSubmission"] = async () => {
    const shown = await openPanel("submission");
    if (!shown.ok) return shown;
    const { map } = page().submission;
    if (typeof map === "string") return refused(map);
    map();
    await pause(0);
    return { ok: true, data: {} };
  };

  const proposeQuote: ChatViews["proposeQuote"] = async (asked) => {
    const shown = await openPanel("submission");
    if (!shown.ok) return shown;
    const { quote, startForm } = page().submission;
    if (quote) return { ok: true, data: { ...quote, opened: false } };
    if (!asked) return refused(VIEW_TEXT.quoteNotAsked);
    startForm();
    const form = await waitFor(() => page().submission.quote, isCurrentFor(PANEL_WAIT_MS, isCurrent));
    return form ? { ok: true, data: { ...form, opened: true } } : refused(VIEW_TEXT.left);
  };

  const proposeScheme: ChatViews["proposeScheme"] = async (words, answered, check) => {
    const { blocked, editBlocked, edit } = page();
    const reason = blocked() ?? editBlocked();
    if (reason !== undefined) return refused(reason);
    const end = await edit({ words, used: used(), ...(answered === undefined ? {} : { answered }) }, signal, check);
    // The next call reads the state of the page, so let the page render the proposal first.
    await pause(0);
    if (end.kind === "stopped") return refused(VIEW_TEXT.left);
    if (end.kind === "refused") return refused(end.reason);
    if (end.kind === "not-scheme-edit") return refused(NO_PROPOSAL[end.reason]);
    if (end.kind === "failed") return notRead(`Assist made no proposal. ${end.reason}`);
    const { number, n, changes, blocked: hasIssue, canConfirm, notNamed, decidesNotes } = end;
    return { ok: true, data: { proposal: number, n, changes, blocked: hasIssue, canConfirm, notNamed, ...(decidesNotes ? { decidesNotes } : {}) } };
  };

  const openReport: ChatViews["openReport"] = async (draft) => (isCurrent() ? { ok: true, data: { kept: page().forms.openReport(draft) } } : refused(VIEW_TEXT.left));

  const openFeedback: ChatViews["openFeedback"] = async () => {
    if (!isCurrent()) return refused(VIEW_TEXT.left);
    page().forms.openFeedback();
    return { ok: true, data: {} };
  };

  // The editor changes no view, so blocked does not stop it. Only the Confirm of the person in the editor saves.
  const openNote: ChatViews["openNote"] = async ({ schemeId, item, name, text }) => {
    const ofScheme = () => (page().notes?.schemeId === schemeId ? page().notes : null);
    // The page loads the notes in the background after the open of the scheme.
    const load = await waitFor(() => (ofScheme()?.load.kind === "loading" ? undefined : ofScheme()?.load), () => isCurrent() && ofScheme() !== null);
    const { writing, canSaveNotes } = page();
    const notes = ofScheme();
    if (!isCurrent() || load === undefined || notes === null) return refused(VIEW_TEXT.left);
    if (writing !== undefined) return refused(writing);
    if (load.kind !== "ready") return refused(VIEW_TEXT.notesNotRead);
    if (load.noRows) return refused(VIEW_TEXT.notesNoRows);
    const isBelow = notes.index.has(itemKey(item));
    const opening = notes.open(item, name, text);
    await pause(0);
    if (opening === "busy") return refused(VIEW_TEXT.noteSaves);
    if (opening === "waits") return refused(VIEW_TEXT.noteAsks);
    if (opening === "not-ready") return refused(VIEW_TEXT.notesNotRead);
    return { ok: true, data: { waits: opening === "asks", extends: isBelow, canSave: canSaveNotes } };
  };

  const proposeStatus: ChatViews["proposeStatus"] = async ({ status, caseId, words, answered }) => {
    const reason = page().blocked();
    if (reason !== undefined) return refused(reason);
    const canPick = page().pickStatus;
    if (typeof canPick === "string") return refused(canPick);
    // The access group first, before the read of a case that is not open. Then the record.
    const forGroup = page().statusRefusal(status);
    if (forGroup !== undefined) return refused(forGroup);
    let target = page().openCase;
    if (caseId !== undefined && target?.caseId !== caseId) {
      const result = await page().openCaseById(caseId, client, signal);
      // The next lines read the state of the page, so let the page render the case first.
      await pause(0);
      if (result && "failed" in result) return notRead(`Assist made no proposal. ${result.failed}`);
      target = result;
    }
    // The person can open another case during the read.
    if (!isCurrent() || !target || page().openCase?.openId !== target.openId) return refused(VIEW_TEXT.left);
    const forRecord = page().statusRefusal(status, target);
    // The reason can hold the status of the record. The person sees it, and the model does not.
    if (forRecord !== undefined) return { ...refused(VIEW_TEXT.recordStops), line: forRecord };
    const { pickStatus } = page();
    if (typeof pickStatus === "string") return refused(pickStatus);
    const made = pickStatus(status, { openCase: target, fromChat: { words, used: used(), kind: "status", ...(answered === undefined ? {} : { answered }) } });
    await pause(0);
    return made ? { ok: true, data: made } : refused(VIEW_TEXT.left);
  };

  // A search that the chat opened covers the page, so it closes before the chat shows another thing.
  const over =
    <Args extends unknown[], T>(view: (...args: Args) => Promise<Shown<T>>) =>
    (...args: Args): Promise<Shown<T>> => {
      page().closeFind();
      return view(...args);
    };
  return {
    showRules: over(showRules),
    testRules: over(testRules),
    compareVersions: over(compareVersions),
    listCases: over(listCases),
    findCases,
    openCase: over(openCase),
    openPanel: over(openPanel),
    proposeScheme: over(proposeScheme),
    openReport: over(openReport),
    openFeedback: over(openFeedback),
    proposeStatus: over(proposeStatus),
    mapSubmission: over(mapSubmission),
    proposeQuote: over(proposeQuote),
    openNote: over(openNote),
  };
}

const VIEW_OF: Readonly<Record<PagePanel, Loop["view"]["kind"]>> = {
  export: "export",
  "answer-sets": "synthetic",
  specification: "specification",
  tables: "tables",
  import: "import",
  build: "build",
  submission: "ingest",
  endorsements: "endorsement-load",
  case: "case",
};

// True for some time only, while isCurrent is true.
function isCurrentFor(ms: number, isCurrent: () => boolean): () => boolean {
  const end = Date.now() + ms;
  return () => isCurrent() && Date.now() < end;
}

function counts(shown: number, total: number, notReadable: number): Shown<ListShown> {
  return { ok: true, data: { shown, total, notReadable } };
}

// The ids and the reasons of a test. A value of the case that a rule read stays in the page.
function testedRules(result: RuleTestResult) {
  const { trace, coverage, questions, notApplied, refused: reason } = result;
  return {
    coverage: coverageLine(coverage),
    refused: reason,
    fired: trace.filter(({ outcome }) => outcome.kind === "fired").map(({ rule }) => ({ ruleId: rule.ruleId, actions: [...new Set(rule.actions.map(({ actionTypeName, actionTypeId }) => actionTypeName ?? `Type ${actionTypeId}`))] })),
    notEvaluated: trace.flatMap(({ rule, outcome }) => (outcome.kind === "not evaluated" ? [{ ruleId: rule.ruleId, reason: safe(outcome.reason) }] : [])),
    notApplied,
    questions,
  };
}

// Each view with a check of the source at the moment of the call. isShared is false after the person changed the source.
export function guardViews(views: ChatViews, isShared: () => boolean): ChatViews {
  const guard =
    <Args extends unknown[], T>(view: (...args: Args) => Promise<Shown<T>>) =>
    async (...args: Args): Promise<Shown<T>> =>
      isShared() ? view(...args) : refused(VIEW_TEXT.sharing);
  return {
    openScheme: async (scheme) => isShared() && views.openScheme(scheme),
    showRules: guard(views.showRules),
    testRules: guard(views.testRules),
    compareVersions: guard(views.compareVersions),
    listCases: guard(views.listCases),
    findCases: guard(views.findCases),
    openCase: guard(views.openCase),
    openPanel: guard(views.openPanel),
    proposeScheme: guard(views.proposeScheme),
    openReport: guard(views.openReport),
    openFeedback: guard(views.openFeedback),
    proposeStatus: guard(views.proposeStatus),
    mapSubmission: guard(views.mapSubmission),
    proposeQuote: guard(views.proposeQuote),
    openNote: guard(views.openNote),
  };
}
