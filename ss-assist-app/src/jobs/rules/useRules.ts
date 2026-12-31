import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import {
  documentTemplatesPath,
  endorsementLibraryPath,
  getDocumentTemplates,
  getEndorsementLibrary,
  type IsCurrent,
  type PagedResult,
} from "../../client/library";
import { getInsurer, getRule, getRules, insurerName, rulesPath } from "../../client/rules";
import { getQuestionSet } from "../../client/schemes";
import { StaleSessionError, type Session, type SessionIdentity } from "../../client/session";
import { rulesToConfirm } from "../../domain/checks/rules/two-document-rules";
import { HIDDEN_RECORDS, type RuleCheckInput } from "../../domain/checks/rules/types";
import type { Issue, Source } from "../../domain/proposal";
import { buildNameIndex, type NameIndex } from "../../domain/question-set/names";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { DocumentTemplateItem, LibraryEndorsement } from "../../domain/rules/library";
import { liveRule } from "../../domain/rules/live-rule";
import { parseRules, type RuleProblem } from "../../domain/rules/parse";
import { choiceQuestionNames, questionTextIndex } from "../../domain/rules/question-text";
import type { QuestionTexts } from "../../domain/rules/words";
import { columnsOf, keyColumnsOf, type RuleTestInputs } from "../../domain/rule-test/run";
import { plainText } from "../plain-text";
import type { Rule } from "../../domain/rules/types";
import { failureReason, plural } from "../text";
import { fieldNames, loopIssue, type LoopStage, type OpenSchemeRef } from "../loop";

// The Load of the rules view: the rules of the open scheme, the name of each insurer of the scheme, the Published set,
// and the endorsement library and the document templates for the rule checks.
// Act parses the rules in the browser. Apply has nothing to do.
// The rules, the insurer names, and the parse result stay in React state only. Nothing here writes to browser storage.
// The Source records hold counts and field names only.

const TEXT = {
  rulesUnreadable: "Assist could not read the rules from SchemeServe.",
  // GET /rules has AdministratorAccess("Rules"), and returns Forbid() for the whole list when one rule fails
  // the access check (RA/Controllers/RulesController.cs:28-44). Forbid() sends no body, so this text gives Core's reason.
  rulesForbidden: "SchemeServe refuses the whole list when you may not read rules, or may not read one rule of the scheme.",
  rulesForbiddenDebug:
    'RulesController.cs:28-44: AdministratorAccess("Rules") on the list, and Forbid() when one rule fails Crud.UserCanAccess. Forbid() sends no body.',
  rulesNotList: "SchemeServe sent the rules in a form that Assist does not expect.",
  unexpected: "Assist stopped because of an unexpected error.",
  insurersNotRead: "Insurers of the scheme not read: the scheme record has no insurer list that Assist can read.",
  noName: "The answer has no name that Assist can read.",
  publishedNotRead: "Published question set not read.",
  publishedNotSet: "SchemeServe sent the question set in a form that Assist does not expect.",
  publishedFallback: "The rules show form names, not question text.",
} as const;

// What the rules view never reads, for the "Not read" box of Context (row RU10 of slice 19). These are not failed reads, so
// they are not in the data of the rules.
export const RULES_VIEW_NOT_READ: readonly string[] = [
  "Lookups not read. The test does not work out a value that comes from a lookup.",
  "Rating file not read. The rules view and the test do not rate.",
];

// True for the not-read line of the Published set. The consequences block shows it, because the rule test reads the
// columns of the set.
export function isPublishedSetNotRead(text: string): boolean {
  return text.startsWith(TEXT.publishedNotRead);
}

export const RULES_SOURCE_ID = "rules";
export const INSURERS_SOURCE_ID = "insurers";
export const PUBLISHED_SET_SOURCE_ID = "published-set";
export const ENDORSEMENT_LIBRARY_SOURCE_ID = "endorsement-library";
export const DOCUMENT_TEMPLATES_SOURCE_ID = "document-templates";
export const RULES_BY_ID_SOURCE_ID = "rules-by-id";

// The sources of the rule checks. A source that Assist did not read, or did not read in full, is null.
export type RuleCheckSources = Omit<RuleCheckInput, "rules">;

export type RulesData = {
  scheme: OpenSchemeRef;
  // The number of items in the list that SchemeServe sent, read or not.
  total: number;
  rules: Rule[];
  // The rules that parseRules left out. The view counts them as "Not read" and shows each problem.
  problems: RuleProblem[];
  // The names of the insurers of the scheme that Assist read, by insurer id.
  insurerNames: ReadonlyMap<number, string>;
  // The plain question text of each form name of the Published set, for the rule words.
  // Empty when Assist did not read the set. The words then use the form names.
  questionTexts: QuestionTexts;
  // The names of the questions and columns with a fixed list of answers, for the chat tools. Absent when Assist did not
  // read the set.
  choiceQuestions?: ReadonlySet<string>;
  checkSources: RuleCheckSources;
  // The child form names of each table or multi-page question of the Published set, for the rule test.
  // Undefined when Assist did not read the set. Scheme configuration only, in React state.
  columns?: RuleTestInputs["columns"];
  // If each of these questions has a key column.
  hasKeyColumn?: RuleTestInputs["hasKeyColumn"];
  sources: Source[];
  notRead: string[];
};

type Outcome =
  | { kind: "loaded"; data: RulesData }
  // failure is the kind and the status of the read, for the chat tools. The view shows the issue.
  | { kind: "failed"; issue: Issue; sources: Source[]; failure?: { kind: ApiFailureKind; status?: number } }
  | { kind: "session-ended" }
  | { kind: "dropped" };

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

// The field names of each item of a list, without repeats. Names only, never values.
function listFieldNames(items: readonly unknown[]): string[] {
  const names = new Set<string>();
  for (const item of items) {
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      for (const name of fieldNames(item as Record<string, unknown>)) names.add(name);
    }
  }
  return [...names];
}

function rulesIssue(kind: ApiFailureKind, status: number | undefined): Issue {
  if (kind === "http" && status === 403) {
    const issue = loopIssue("Load", `${failureReason(TEXT.rulesUnreadable, kind, status)} ${TEXT.rulesForbidden}`);
    issue.debug = TEXT.rulesForbiddenDebug;
    return issue;
  }
  return loopIssue("Load", failureReason(TEXT.rulesUnreadable, kind, status));
}

function insurerNotRead(id: number, kind: ApiFailureKind | "no-name", status: number | undefined): string {
  const base = `Name of insurer ${id} not read.`;
  return kind === "no-name" ? `${base} ${TEXT.noName}` : failureReason(base, kind, status);
}

export function rulesNotReadText(count: number): string {
  return count === 1
    ? "1 rule not read: its fields do not match the rule list that Assist expects."
    : `${count} rules not read: their fields do not match the rule list that Assist expects.`;
}

// The reply in the conversation after the rules are read.
export function rulesReply(data: RulesData, readOnly: boolean): string {
  const text = `I read ${plural(data.total, "rule", "rules")} of ${data.scheme.name}. The rules view is open, grouped by status in run order. Nothing here changes the scheme.`;
  return readOnly ? `${text} Live is read only, and this view only reads.` : text;
}

// The scheme record's insurer ids first, then the other named insurer ids of the rules, from low to high.
export function insurerIdsToRead(schemeIds: readonly number[] | null, rules: readonly Rule[]): number[] {
  const fromScheme = schemeIds ?? [];
  const fromRules = [...new Set(rules.map((rule) => rule.insurerId))]
    .filter((id) => id !== 0 && !fromScheme.includes(id))
    .sort((a, b) => a - b);
  return [...new Set(fromScheme), ...fromRules];
}

// The most reads by id at one time. A burst of reads can get 429 from SchemeServe (client/retry.ts:3-11).
export const RULE_READS_AT_ONCE = 4;

// GET /rules/{id} for each id, at most RULE_READS_AT_ONCE at one time. No new read starts after isCurrent gives false,
// or after a read ends the session.
// The answers keep the order of the ids. An id with no read is left out, and the caller then drops the load.
async function readRulesById(api: ApiClient, ids: readonly number[], isCurrent: () => boolean) {
  const answers: { id: number; result: Awaited<ReturnType<typeof getRule>> }[] = [];
  let next = 0;
  // A read that ends the session stops every worker.
  let ended = false;
  const worker = async () => {
    while (next < ids.length && !ended && isCurrent()) {
      const index = next++;
      const result = await getRule(api, ids[index]);
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) ended = true;
      answers[index] = { id: ids[index], result };
    }
  };
  await Promise.all(Array.from({ length: Math.min(RULE_READS_AT_ONCE, ids.length) }, worker));
  return answers.filter((answer) => answer !== undefined);
}

function ruleByIdNotRead(id: number, kind: ApiFailureKind | "not-rule", status: number | undefined): string {
  const keeps = "The two document rules check keeps its warning for this rule.";
  if (kind === "not-rule") return `Rule ${id} not read by id. SchemeServe sent a body that is not this rule. ${keeps}`;
  return `${failureReason(`Rule ${id} not read by id.`, kind, status)} ${keeps}`;
}

function publishedNotRead(reason: string): string {
  return `${TEXT.publishedNotRead} ${reason} ${TEXT.publishedFallback}`.replace(/\s+/g, " ");
}

type PublishedRead =
  | { kind: "read"; source: Source; texts: QuestionTexts; choices: ReadonlySet<string>; nameIndex: NameIndex; columns: RuleTestInputs["columns"]; hasKeyColumn: RuleTestInputs["hasKeyColumn"] }
  | { kind: "not-read"; text: string }
  | { kind: "session-ended" };

// The Published question set, for the question text of the rule words. Cases run on the published set.
// The set stays in this function. Only the question texts, the names of the choice questions, and the column names by form
// name leave it, in React state.
async function readPublishedSet(api: ApiClient, identity: SessionIdentity, schemeId: number): Promise<PublishedRead> {
  const result = await getQuestionSet(api, schemeId, "published");
  if (!result.ok) {
    if (ended(result.kind)) return { kind: "session-ended" };
    return { kind: "not-read", text: publishedNotRead(failureReason("", result.kind, result.status)) };
  }
  const parsed = parseQuestionSet(result.data);
  if (!parsed.ok) return { kind: "not-read", text: publishedNotRead(TEXT.publishedNotSet) };
  const summary = summarizeQuestionSet(parsed.set);
  const data = result.data;
  return {
    kind: "read",
    texts: questionTextIndex(parsed.set, plainText),
    choices: choiceQuestionNames(parsed.set),
    nameIndex: buildNameIndex(parsed.set),
    columns: columnsOf(parsed.set),
    hasKeyColumn: keyColumnsOf(parsed.set),
    source: {
      id: PUBLISHED_SET_SOURCE_ID,
      name: "Question set, published",
      environment: identity.environment,
      path: `/questionsets/scheme/${schemeId}/published`,
      readAt: new Date().toISOString(),
      size: { pages: summary.pages, questions: summary.questions, columns: summary.columns },
      fields: typeof data === "object" && data !== null && !Array.isArray(data) ? fieldNames(data as Record<string, unknown>) : [],
    },
  };
}

type ListSource<T> = {
  id: string;
  name: string;
  // The singular and the plural noun of an item, such as "endorsement". The plural is also the key of the Source size.
  one: string;
  noun: string;
  read: (api: ApiClient, schemeId: number, isCurrent: IsCurrent) => Promise<PagedResult<T>>;
};

const LIBRARY_SOURCE: ListSource<LibraryEndorsement> = {
  id: ENDORSEMENT_LIBRARY_SOURCE_ID,
  name: "Endorsement library",
  one: "endorsement",
  noun: "endorsements",
  read: getEndorsementLibrary,
};

const TEMPLATES_SOURCE: ListSource<DocumentTemplateItem> = {
  id: DOCUMENT_TEMPLATES_SOURCE_ID,
  name: "Document templates",
  one: "template",
  noun: "templates",
  read: getDocumentTemplates,
};

type ListRead<T> =
  | { kind: "read"; source: Source; items: T[] | null; notRead: string | null }
  | { kind: "not-read"; text: string }
  | { kind: "session-ended" }
  | { kind: "dropped" };

// One paged list for the rule checks. A count that differs from the count that Core reported is a "Not read" entry,
// and the checks get null, so that a check never runs on part of a list. The Source still shows what Assist read.
// The walk stops between two pages when the read is no longer current.
async function readList<T>(
  api: ApiClient,
  identity: SessionIdentity,
  schemeId: number,
  list: ListSource<T>,
  path: string,
  isCurrent: IsCurrent,
): Promise<ListRead<T>> {
  const result = await list.read(api, schemeId, isCurrent);
  if (!result.ok) {
    if (result.kind === "dropped") return { kind: "dropped" };
    if (ended(result.kind)) return { kind: "session-ended" };
    return { kind: "not-read", text: failureReason(`${list.name} not read.`, result.kind, result.status) };
  }
  const { items, reported } = result.data;
  const source: Source = {
    id: list.id,
    name: list.name,
    environment: identity.environment,
    path,
    readAt: new Date().toISOString(),
    size: { [list.noun]: items.length },
  };
  if (items.length === reported) return { kind: "read", source, items, notRead: null };
  const notRead = `${list.name}: the count differs from the count that SchemeServe reported. SchemeServe reported ${plural(reported, list.one, list.noun)}, and Assist read ${items.length}.`;
  return { kind: "read", source, items: null, notRead };
}

// Load, then Act. Each SchemeServe call is a GET. A failed read is not tried again.
export async function loadRules(
  api: ApiClient,
  identity: SessionIdentity,
  scheme: OpenSchemeRef,
  isCurrent: () => boolean,
): Promise<Outcome> {
  const read = await getRules(api, scheme.schemeId);
  // A session that ended has no current identity, so check the end before the identity.
  if (!read.ok && ended(read.kind)) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  if (!read.ok) return { kind: "failed", issue: rulesIssue(read.kind, read.status), sources: [], failure: { kind: read.kind, status: read.status } };
  if (!Array.isArray(read.data)) {
    return { kind: "failed", issue: loopIssue("Load", `${TEXT.rulesUnreadable} ${TEXT.rulesNotList}`), sources: [], failure: { kind: "bad-json" } };
  }
  const list: unknown[] = read.data;
  const rulesSource: Source = {
    id: RULES_SOURCE_ID,
    name: "Rules",
    environment: identity.environment,
    path: rulesPath(scheme.schemeId),
    readAt: new Date().toISOString(),
    size: { rules: list.length },
    fields: listFieldNames(list),
  };

  // Act: parse in the browser. A rule that does not parse stays out of the view, and "Not read" counts it.
  const parsed = parseRules(list);

  const sources: Source[] = [rulesSource];
  const notRead: string[] = [];
  if (parsed.problems.length > 0) notRead.push(rulesNotReadText(parsed.problems.length));
  if (scheme.insurerIds === null) notRead.push(TEXT.insurersNotRead);
  // The checks say so only when they have no other finding, so the list of sources says it each time.
  if (scheme.otherAccount) notRead.push(HIDDEN_RECORDS);

  // The names of the insurers of the scheme record and of every named insurer on a rule, so that each
  // "Insurer <id>" on a row has a "Not read" entry. Insurer 0 is any insurer and has no record.
  const insurerNames = new Map<number, string>();
  const ids = insurerIdsToRead(scheme.insurerIds, parsed.rules);
  // The Published set reads beside the insurer names.
  const publishedRead = readPublishedSet(api, identity, scheme.schemeId);
  // A return before the await below must not leave a rejection with no handler. The await still sees the rejection.
  publishedRead.catch(() => undefined);
  // The endorsement library and the document templates read beside them, for the rule checks.
  const libraryRead = readList(api, identity, scheme.schemeId, LIBRARY_SOURCE, endorsementLibraryPath(scheme.schemeId), isCurrent);
  const templatesRead = readList(api, identity, scheme.schemeId, TEMPLATES_SOURCE, documentTemplatesPath(scheme.schemeId), isCurrent);
  libraryRead.catch(() => undefined);
  templatesRead.catch(() => undefined);
  // The rules of each candidate pair of the two document rules check, read by id to confirm their live conditions
  // (reading EXCLUSIVE_EQUAL_TESTS). Each id once.
  const confirmIds = rulesToConfirm(parsed.rules, parsed.problems.length);
  const byIdRead = readRulesById(api, confirmIds, isCurrent);
  byIdRead.catch(() => undefined);
  if (scheme.insurerIds !== null || ids.length > 0) {
    const reads = await Promise.all(ids.map(async (id) => ({ id, result: await getInsurer(api, id) })));
    if (reads.some(({ result }) => !result.ok && ended(result.kind))) return { kind: "session-ended" };
    if (!isCurrent()) return { kind: "dropped" };
    const records: Record<string, unknown>[] = [];
    for (const { id, result } of reads) {
      if (!result.ok) {
        notRead.push(insurerNotRead(id, result.kind, result.status));
        continue;
      }
      records.push(result.data);
      const name = insurerName(result.data);
      if (name === null) notRead.push(insurerNotRead(id, "no-name", undefined));
      else insurerNames.set(id, name);
    }
    sources.push({
      id: INSURERS_SOURCE_ID,
      name: "Insurers on the scheme",
      environment: identity.environment,
      path: "/insurers/{id}",
      readAt: new Date().toISOString(),
      size: { insurers: insurerNames.size },
      fields: listFieldNames(records),
      // Each insurer read by id with its name, so that the card lists them (slice 7 Task 19).
      records: [...insurerNames].map(([id, name]) => ({ id, name })),
    });
  }

  const published = await publishedRead;
  if (published.kind === "session-ended") return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  let questionTexts: QuestionTexts = new Map();
  let nameIndex: NameIndex | null = null;
  let columns: RuleTestInputs["columns"];
  let hasKeyColumn: RuleTestInputs["hasKeyColumn"];
  if (published.kind === "read") {
    columns = published.columns;
    hasKeyColumn = published.hasKeyColumn;
    sources.push(published.source);
    questionTexts = published.texts;
    nameIndex = published.nameIndex;
  } else {
    notRead.push(published.text);
  }

  const [libraryList, templatesList] = await Promise.all([libraryRead, templatesRead]);
  if (libraryList.kind === "session-ended" || templatesList.kind === "session-ended") return { kind: "session-ended" };
  if (libraryList.kind === "dropped" || templatesList.kind === "dropped" || !isCurrent()) return { kind: "dropped" };
  const listItems = <T,>(read: ListRead<T>): T[] | null => {
    if (read.kind === "not-read") {
      notRead.push(read.text);
      return null;
    }
    if (read.kind !== "read") return null;
    sources.push(read.source);
    if (read.notRead !== null) notRead.push(read.notRead);
    return read.items;
  };
  const byId = await byIdRead;
  if (byId.some(({ result }) => !result.ok && ended(result.kind))) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  let liveRules: Map<number, Rule> | null = null;
  if (confirmIds.length > 0) {
    liveRules = new Map();
    for (const { id, result } of byId) {
      const rule = result.ok ? liveRule(result.data, id) : null;
      if (rule !== null) liveRules.set(id, rule);
      else notRead.push(ruleByIdNotRead(id, result.ok ? "not-rule" : result.kind, result.ok ? undefined : result.status));
    }
    sources.push({
      id: RULES_BY_ID_SOURCE_ID,
      name: "Rules read by id",
      environment: identity.environment,
      path: "/rules/{id}",
      readAt: new Date().toISOString(),
      size: { rules: liveRules.size },
      note: "Read to confirm the live conditions for the two document rules check.",
    });
  }
  const checkSources: RuleCheckSources = {
    library: listItems(libraryList),
    templates: listItems(templatesList),
    insurerIds: scheme.insurerIds,
    nameIndex,
    liveRules,
    rulesNotRead: parsed.problems.length,
    otherAccount: scheme.otherAccount === true,
  };

  return {
    kind: "loaded",
    data: { scheme, total: list.length, rules: parsed.rules, problems: parsed.problems, insurerNames, questionTexts, choiceQuestions: published.kind === "read" ? published.choices : undefined, checkSources, columns, hasKeyColumn, sources, notRead },
  };
}

type RulesOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  loop: {
    begin: (title: string) => number;
    stop: (stage: LoopStage, issue: Issue, sources: Source[], token?: number) => void;
    showRules: (reply?: string, token?: number) => boolean;
  };
};

export function useRules({ session, fetch, onSessionEnded, loop }: RulesOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The rules of the last scheme that Assist read. React state only.
  const [data, setData] = useState<RulesData | undefined>(undefined);
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const { begin, stop, showRules } = loop;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  // Opens the rules view of the scheme. When the rules of this open of the scheme are already read, the view comes back
  // with no new read. Otherwise it reads them. A failed read is not tried again until the person asks.
  // It gives true when the rules view of this scheme shows. A tool of the chat gives the client of its usage job, and quiet,
  // because its own line says what it did.
  const open = useCallback(
    async (scheme: OpenSchemeRef, { client = api, quiet = false }: { client?: ApiClient; quiet?: boolean } = {}): Promise<boolean> => {
      // The rules in memory belong to one open of the scheme. A new open of the same scheme reads them again.
      if (data && data.scheme.openId === scheme.openId) return showRules();
      const request = ++latest.current;
      const token = begin(`Reading the rules of ${scheme.name}`);
      const current = () => mounted.current && request === latest.current && session.current() === session.identity;

      let outcome: Outcome;
      try {
        outcome = await loadRules(client, session.identity, scheme, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome =
          error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", issue: loopIssue("Load", TEXT.unexpected), sources: [] };
      }

      if (!mounted.current) return false;
      if (outcome.kind === "session-ended") {
        endedRef.current();
        return false;
      }
      if (outcome.kind === "dropped" || !current()) return false;
      // A view that the person chose after the read began wins. The late outcome gives no view and no reply.
      if (outcome.kind === "failed") {
        stop("Load", outcome.issue, outcome.sources, token);
        return false;
      }
      if (!showRules(quiet ? undefined : rulesReply(outcome.data, session.identity.readOnly), token)) return false;
      setData(outcome.data);
      return true;
    },
    [api, session, data, begin, stop, showRules],
  );

  return { data, open };
}
