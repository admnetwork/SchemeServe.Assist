import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../client/api";
import type { FetchLike } from "../client/auth";
import { listDataLookups } from "../client/data-lookups";
import { listAccountInsurers, listSchemeInsurers, type SchemeInsurersResult } from "../client/insurers";
import { getQuestionSet, getScheme, isId, type QuestionSetVersion } from "../client/schemes";
import { StaleSessionError, type Session, type SessionIdentity } from "../client/session";
import { ALL_CHECKS, checkIssues, checksForVersion, runChecks } from "../domain/checks/run-checks";
import type { Check, CheckResult } from "../domain/checks/types";
import { sameJson } from "../domain/change/diff";
import type { Issue, Proposal, Source } from "../domain/proposal";
import { buildNameIndex, formNames } from "../domain/question-set/names";
import { findUnknownFields, parseQuestionSet } from "../domain/question-set/parse";
import { summarizeQuestionSet } from "../domain/question-set/summary";
import type { QuestionSet } from "../domain/question-set/types";
import type { SchemeChoice } from "./FindScheme";
import type { InsurersRead, LookupsRead, OpenBase } from "./scheme-edit-proposal";
import { failureReason } from "./text";
import { fieldNames, loopIssue, type Loop, type OpenSchemeRef, type OtherProposal } from "./useLoop";

// The loop for "open a scheme". Load reads the scheme and the chosen version of the question set.
// Act parses the set and runs the checks in the browser, with code. Apply has no steps.
// For the Saved version, Load also reads the data lookups, once for each open, for a scheme edit. The open shows
// before the lookups finish. A scheme edit waits for them.
// For the Saved version, Load also reads every insurer of the scheme and every insurer of the account (plan Task 25),
// once for each open, beside the lookups. A failed or incomplete insurer read does not stop the open or a scheme edit.
// Nothing here calls the Assist API or writes to browser storage. The parsed set, the lookups, and the insurers stay in
// React state.

const VERSION_LABEL: Readonly<Record<QuestionSetVersion, string>> = { saved: "saved", published: "published" };

const TEXT = {
  schemeUnreadable: "Assist could not read the scheme from SchemeServe.",
  setUnreadable: "Assist could not read the question set from SchemeServe.",
  unexpected: "Assist stopped because of an unexpected error.",
  cancelled: "Assist stopped the open of the scheme, because the chat reply stopped. Select a version to open it again.",
  parseTitle: "Assist cannot read this question set",
  parseReason: "SchemeServe sent the question set in a form that Assist does not expect. Assist runs no checks on it.",
  readAgainParse: "SchemeServe sent the question set in a form that Assist does not expect.",
  riskGroupsNotRead: "Risk groups: Core returns them only to a user of the owning account",
  repeatedId: "The proposal has the id of an earlier proposal in this session.",
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The insurers list of the scheme record (SchemesApi/Models/Schemes/Scheme.cs:104, a List<int>).
// Null when the field is absent or holds a value that is not an id. Ids only, never names.
export function schemeInsurerIds(scheme: Record<string, unknown>): number[] | null {
  const value = scheme.insurers;
  if (!Array.isArray(value) || !value.every(isId)) return null;
  return [...new Set(value)];
}

// The Renewable flag of the scheme record (SchemesApi/Models/Schemes/Scheme.cs:75), or null when it is not a boolean.
export function schemeRenewable(scheme: Record<string, unknown>): boolean | null {
  return typeof scheme.renewable === "boolean" ? scheme.renewable : null;
}

// The Disabled flag of the scheme record: true when the scheme is hidden (slice 15 Task 14). Scheme.cs:45-46 sets
// DefaultValueHandling.Ignore, so Core leaves out a false value. No field means visible. Null when the field is not a boolean.
export function schemeHidden(scheme: Record<string, unknown>): boolean | null {
  if (!("disabled" in scheme)) return false;
  return typeof scheme.disabled === "boolean" ? scheme.disabled : null;
}

export function schemeTitle(choice: SchemeChoice): string {
  return choice.name || `scheme ${choice.schemeId}`;
}

// The question-set counts for the Source row. The keys are plural nouns, so the row can show "1 risk group".
function setSize(set: QuestionSet): Record<string, number> {
  const summary = summarizeQuestionSet(set);
  return {
    pages: summary.pages,
    questions: summary.questions,
    columns: summary.columns,
    "question triggers": summary.questionTriggers,
    "page triggers": summary.pageTriggers,
    validators: summary.validators,
    "risk groups": summary.riskGroups,
  };
}

// The parse issues as one blocking issue in plain words. The debug field names the place and the expected shape,
// never an input value. The UI shows it only in Debug.
function parseIssue(issues: readonly { path: string; message: string }[]): Issue {
  const issue: Issue = { id: "open-scheme:parse", title: TEXT.parseTitle, reason: TEXT.parseReason, blocking: true };
  const first = issues[0];
  if (first) {
    const count = issues.length === 1 ? "1 place does not match" : `${issues.length} places do not match`;
    issue.debug = `${count}. The first is ${first.path}: ${first.message}.`;
  }
  return issue;
}

// The form names of the last saved set, for the checks. For the saved version, the opened set is the last saved set.
// For the published version Assist did not read the saved set, so savedNames is null.
// formNames needs the last saved set as its input. See formNames in src/domain/question-set/names.ts.
function savedNames(set: QuestionSet, version: QuestionSetVersion): ReadonlySet<string> | null {
  return version === "saved" ? formNames(set) : null;
}

export type OpenedScheme = OtherProposal & { riskGroupsRead: boolean; scheme: OpenSchemeRef };

export const QUESTION_SET_SOURCE_ID = "question-set";


// The state of the last open. The chip shows "Not opened" after a failure.
export type OpenStatus = "opening" | "opened" | "failed";

// The result of a read of the Saved set again for a base (plan Task 8 of slice 2a).
// - "read": base is the base that holds the read. It is the same base when the read equals the set of the base.
//   source is the read as a question-set source, with its time and its counts. It is absent for the base of an open,
//   because the sources of that base already hold its read.
// - "failed": detail says why in plain words, such as "SchemeServe returned status 500.". It can be empty.
// - "changed": another open, a save, a new session, or an unmount replaced the base. Nothing uses the read.
export type ReadAgain = { kind: "read"; base: OpenBase; source?: Source } | { kind: "failed"; detail: string } | { kind: "changed" };

// The question set of the last open. Another part, such as the answers of a case, uses it so that it does not read
// the same set again.
// - set is the parsed set, or null when the set did not parse or the read failed.
// - failure is the reason of a failed read of the set, in plain words, such as "SchemeServe returned status 403.".
//   It is undefined when Assist read the set, or did not send the read of the set.
export type OpenedSet = { schemeId: number; version: QuestionSetVersion; set: QuestionSet | null; failure?: string };

// Build the proposal for one open. The sources hold counts and field names only, never values.
export function buildSchemeProposal(input: {
  id: string;
  identity: SessionIdentity;
  choice: SchemeChoice;
  scheme: Record<string, unknown>;
  questionSet: unknown;
  readAt: Date;
  // The checks to run. The default is every check.
  checks?: readonly Check[];
}): OpenedScheme {
  const { identity, choice, scheme, questionSet, readAt, checks } = input;
  const readAtText = readAt.toISOString();
  const schemeFields = fieldNames(scheme);
  const schemeSource: Source = {
    id: "scheme",
    name: "Scheme",
    environment: identity.environment,
    path: `/schemes/${choice.schemeId}`,
    readAt: readAtText,
    size: { fields: schemeFields.length },
    fields: schemeFields,
  };

  const parsed = parseQuestionSet(questionSet);
  const setSource: Source = {
    id: QUESTION_SET_SOURCE_ID,
    name: `Question set, ${VERSION_LABEL[choice.version]}`,
    environment: identity.environment,
    path: `/questionsets/scheme/${choice.schemeId}/${choice.version}`,
    readAt: readAtText,
    // A set that does not parse has no counts.
    size: parsed.ok ? setSize(parsed.set) : {},
    fields: isObject(questionSet) ? fieldNames(questionSet) : [],
  };

  // Core gives the risk groups only when user.IsMasterUser and the user's MasterAccountId is the scheme's.
  // Every other user gets an empty list. SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:144-153.
  // IsMasterUser is false for a user in a sub-account, also a sub-account of the owner.
  // SchemeServe.BaseApi/Models/LoggedInUser.cs:322. The session cannot tell these users apart.
  // Core refuses a save with no risk group named Main (SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350).
  // So an empty list never means "no risk groups". A set from before that check is also shown as "not read".
  // An empty list is therefore always "not read", whatever the account.
  const riskGroupsRead = parsed.ok && parsed.set.riskGroups.length > 0;
  const notRead: string[] = [];
  if (parsed.ok && !riskGroupsRead) notRead.push(TEXT.riskGroupsNotRead);

  // Act runs the checks in the browser, only on a set that parses.
  // A parse failure gives a blocking issue and no check results.
  const act: { issues: Issue[]; checks?: CheckResult[]; checkNotes?: string[] } = { issues: [] };
  if (parsed.ok) {
    // Build the name index once. Each check reads the same index.
    const checkInput = {
      set: parsed.set,
      nameIndex: buildNameIndex(parsed.set),
      version: choice.version,
      savedNames: savedNames(parsed.set, choice.version),
      riskGroupsRead,
    };
    // The published version leaves out the checks that need the saved names. Part 2 says so in a note.
    const chosen = checksForVersion(choice.version, checks ?? ALL_CHECKS);
    act.checks = runChecks(checkInput, chosen.checks);
    act.issues = checkIssues(act.checks);
    if (chosen.note !== null) act.checkNotes = [chosen.note];
  } else {
    act.issues = [parseIssue(parsed.issues)];
  }

  const proposal: Proposal = {
    id: input.id,
    title: `Open ${schemeTitle(choice)}`,
    environment: identity.environment,
    accountId: String(identity.accountId),
    context: { sources: [schemeSource, setSource], notRead },
    action: {
      method: { kind: "code" },
      coverage: [],
      evidence: [],
      questions: [],
      ...act,
    },
    change: { steps: [] },
    result: null,
  };
  const opened: OpenedScheme = {
    proposal,
    sources: proposal.context.sources,
    riskGroupsRead,
    scheme: {
      schemeId: choice.schemeId,
      name: schemeTitle(choice),
      insurerIds: schemeInsurerIds(scheme),
      openId: input.id,
      renewable: schemeRenewable(scheme),
      hidden: schemeHidden(scheme),
    },
  };
  if (parsed.ok) opened.questionSet = parsed.set;
  return opened;
}

type Outcome =
  | { kind: "opened"; opened: OpenedScheme; raw: unknown }
  // setFailure is set when the read of the question set failed. See OpenedSet.
  | { kind: "failed"; issue: Issue; sources: Source[]; setFailure?: string }
  | { kind: "session-ended" }
  | { kind: "dropped" };

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

// Load, then Act. Each SchemeServe call is a GET. An open that is no longer current sends no further read.
async function runOpen(
  api: ApiClient,
  identity: SessionIdentity,
  choice: SchemeChoice,
  id: string,
  isCurrent: () => boolean,
): Promise<Outcome> {
  const scheme = await getScheme(api, choice.schemeId);
  // A session that ended has no current identity, so check the end before the identity.
  if (!scheme.ok && ended(scheme.kind)) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  if (!scheme.ok) {
    return { kind: "failed", issue: loopIssue("Load", failureReason(TEXT.schemeUnreadable, scheme.kind, scheme.status)), sources: [] };
  }
  const set = await getQuestionSet(api, choice.schemeId, choice.version);
  if (!set.ok) {
    if (ended(set.kind)) return { kind: "session-ended" };
    return {
      kind: "failed",
      issue: loopIssue("Load", failureReason(TEXT.setUnreadable, set.kind, set.status)),
      sources: [],
      setFailure: failureReason("", set.kind, set.status).trim(),
    };
  }
  const opened = buildSchemeProposal({ id, identity, choice, scheme: scheme.data, questionSet: set.data, readAt: new Date() });
  return { kind: "opened", opened, raw: set.data };
}

// Read every page of the data lookups. A session that ended gives "session-ended". Any other failure, also an
// error, gives a result that is not ok, so a scheme edit never waits for ever.
// When isCurrent is false, the read sends no further page. The open is then not current, so nothing uses the result.
async function readLookups(api: ApiClient, isCurrent: () => boolean): Promise<LookupsRead | "session-ended"> {
  try {
    const read = await listDataLookups(api, isCurrent);
    if (read.ok) return { ok: true, list: read.data, readAt: new Date().toISOString() };
    if (read.kind !== "incomplete" && read.kind !== "stopped" && ended(read.kind)) return "session-ended";
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

// Read every insurer of the scheme, or of the account: read is the list read. A session that ended gives
// "session-ended". A list that is not whole gives "incomplete". Any other failure, also an error, gives "failed", so a
// later wait never lasts for ever. When the read is no longer current, it sends no further page and gives "failed".
async function readInsurers(read: () => Promise<SchemeInsurersResult>): Promise<InsurersRead | "session-ended"> {
  try {
    const result = await read();
    if (result.ok) return { status: "loaded", list: result.data, readAt: new Date().toISOString() };
    if (result.kind === "incomplete") return { status: "incomplete" };
    if (result.kind !== "stopped" && ended(result.kind)) return "session-ended";
    return { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

type OpenSchemeOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The session list of useLoop. The open-scheme proposals join it. This hook keeps no second list.
  loop: Pick<Loop, "begin" | "stop" | "add">;
};

export function useOpenScheme({ session, fetch, onSessionEnded, loop }: OpenSchemeOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The open scheme and its version. Its values stay in React state only.
  const [subject, setSubject] = useState<SchemeChoice | undefined>(undefined);
  const [status, setStatus] = useState<OpenStatus>("opening");
  const [openedSet, setOpenedSet] = useState<OpenedSet | undefined>(undefined);
  // The base of a scheme edit: the parsed Saved set of the last open, with its sources and lookups. In memory only.
  // The ref holds the same base, so a late reply can check that the base it used is still the open base.
  const [editBase, setEditBase] = useState<OpenBase | undefined>(undefined);
  const editBaseRef = useRef<OpenBase | undefined>(undefined);
  // The bases that a save with an unknown outcome retired. A save from such a base could race the unclear save.
  // A new open gives a new base. The state is a count, so a retire renders the workspace again.
  const retired = useRef(new WeakSet<OpenBase>());
  // The bases that hold a read of the Saved set from Core: the base of an open, and the base of a read again. A base
  // that a save made holds the save response, so it is not in this set. The read of each base in progress is in reads.
  // The value is the source of the read again, or null for the base of an open.
  const fresh = useRef(new WeakMap<OpenBase, Source | null>());
  const reads = useRef(new WeakMap<OpenBase, Promise<ReadAgain>>());
  // Each read again in progress watches the base. A change of the base, other than by the read itself, ends the wait
  // at once, also when the GET never answers.
  const watchers = useRef(new Set<() => void>());
  const [, setRetiredCount] = useState(0);
  const changeBase = useCallback((base: OpenBase | undefined) => {
    editBaseRef.current = base;
    setEditBase(base);
    for (const watcher of [...watchers.current]) watcher();
  }, []);
  // Only the last open counts. A result of an earlier open, or of an earlier version, is dropped.
  const latest = useRef(0);
  const nextId = useRef(1);
  // The scheme that is open now, or undefined while an open runs and after a failed open. A chat turn reads it between two
  // renders.
  const openNow = useRef<SchemeChoice | undefined>(undefined);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const { begin, stop, add } = loop;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
      for (const watcher of [...watchers.current]) watcher();
    };
  }, []);

  const open = useCallback(
    // It gives the open scheme when the open added its proposal, else undefined.
    // client is the client of the usage job that opens the scheme (slice 14 Task 13). An open by hand has no job.
    async (choice: SchemeChoice, client: ApiClient = api): Promise<OpenSchemeRef | undefined> => {
      const request = ++latest.current;
      openNow.current = undefined;
      setSubject(choice);
      setStatus("opening");
      setOpenedSet(undefined);
      changeBase(undefined);
      begin(`Opening ${schemeTitle(choice)}`);
      const id = `open-scheme-${session.identity.revision}-${nextId.current++}`;
      const current = () => mounted.current && request === latest.current && session.current() === session.identity;

      let outcome: Outcome;
      try {
        outcome = await runOpen(client, session.identity, choice, id, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", issue: loopIssue("Load", TEXT.unexpected), sources: [] };
      }

      if (!mounted.current) return undefined;
      // A session that ended has no current identity, so check the end before the identity.
      if (outcome.kind === "session-ended") {
        endedRef.current();
        return undefined;
      }
      if (outcome.kind === "dropped" || !current()) return undefined;
      if (outcome.kind === "failed") {
        if (outcome.setFailure !== undefined) {
          setOpenedSet({ schemeId: choice.schemeId, version: choice.version, set: null, failure: outcome.setFailure });
        }
        setStatus("failed");
        stop("Load", outcome.issue, outcome.sources);
        return undefined;
      }
      if (add(outcome.opened) !== undefined) {
        const { opened } = outcome;
        // A scheme edit applies to the Saved version only, so only its open reads the lookups, after the open shows.
        if (choice.version === "saved" && opened.questionSet) {
          // A later open, a new session, or an unmount stops each list read before its next page.
          const read = readLookups(client, current);
          void read.then((result) => {
            if (result === "session-ended" && mounted.current) endedRef.current();
          });
          const insurers = readInsurers(() => listSchemeInsurers(client, choice.schemeId, current));
          void insurers.then((result) => {
            if (result === "session-ended" && mounted.current) endedRef.current();
          });
          const accountInsurers = readInsurers(() => listAccountInsurers(client, current));
          void accountInsurers.then((result) => {
            if (result === "session-ended" && mounted.current) endedRef.current();
          });
          const base: OpenBase = {
            schemeId: choice.schemeId,
            name: schemeTitle(choice),
            set: opened.questionSet,
            sources: opened.sources,
            notRead: opened.proposal.context.notRead,
            riskGroupsRead: opened.riskGroupsRead,
            raw: outcome.raw,
            unknownFields: findUnknownFields(outcome.raw),
            lookups: read.then((result) => (result === "session-ended" ? { ok: false } : result)),
            insurers: insurers.then((result): InsurersRead => (result === "session-ended" ? { status: "failed" } : result)),
            accountInsurers: accountInsurers.then((result): InsurersRead => (result === "session-ended" ? { status: "failed" } : result)),
            scheme: opened.scheme,
          };
          // The open read the set from Core, so a request from this base needs no read again.
          fresh.current.set(base, null);
          changeBase(base);
        }
        setOpenedSet({ schemeId: choice.schemeId, version: choice.version, set: opened.questionSet ?? null });
        setStatus("opened");
        openNow.current = choice;
        return opened.scheme;
      }
      // The session list refused the id. Stop with a blocking issue, so the view does not stay on "Opening".
      setStatus("failed");
      stop("Act", loopIssue("Act", TEXT.repeatedId), outcome.opened.sources);
      return undefined;
    },
    [api, session, begin, stop, add, changeBase],
  );

  // A change of version reads that version again and adds a new proposal.
  // After a failed open, a click on the same version tries again.
  const changeVersion = useCallback(
    (version: QuestionSetVersion) => {
      if (!subject) return;
      if (subject.version === version && status !== "failed") return;
      void open({ ...subject, version });
    },
    [subject, status, open],
  );

  // True while the base is the base of the last open. A new open, also of the same scheme and version, gives a new base.
  const isOpenBase = useCallback((base: OpenBase) => editBaseRef.current === base && !retired.current.has(base), []);

  // The open base now, read through the ref. A callback that a render made earlier reads the base of the last open,
  // not the base of that render.
  const currentBase = useCallback(() => editBaseRef.current, []);

  // True when a save with an unknown outcome retired the base.
  const isRetired = useCallback((base: OpenBase) => retired.current.has(base), []);

  // After step 1 ends "outcome unknown", the save may still land at Core. No proposal from this base may save, and no
  // new request may start from it, until a new open.
  const retireBase = useCallback((used: OpenBase) => {
    if (retired.current.has(used)) return;
    retired.current.add(used);
    setRetiredCount((count) => count + 1);
    // A read again of this base in progress ends, so it can never make a base that is not retired.
    for (const watcher of [...watchers.current]) watcher();
  }, []);

  // After a save that passes its read-back, the set that Core returned becomes the base, so the next request starts
  // from it. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, "Architecture decisions". The base changes only
  // while it is still the base that the save used. Returns the new base, or undefined when another open replaced it.
  const replaceBase = useCallback(
    (used: OpenBase, set: QuestionSet, raw: unknown): OpenBase | undefined => {
      if (editBaseRef.current !== used) return undefined;
      const readAt = new Date().toISOString();
      const sources = used.sources.map((source) => (source.id === QUESTION_SET_SOURCE_ID ? { ...source, readAt, size: setSize(set) } : source));
      const next: OpenBase = { ...used, set, sources, raw, unknownFields: findUnknownFields(raw) };
      changeBase(next);
      return next;
    },
    [changeBase],
  );

  // A base that holds a read of the Saved set from Core (plan Task 8 of slice 2a). For a base from the open or from an
  // earlier read, it gives that base and sends nothing. For a base that a save made, it reads the Saved set again with a
  // GET. When the read equals the set of the base, the base stays, so a queue of later changes stays too. Otherwise
  // the read becomes the base. A failed read never gives the old base: the caller must say so. A second call for the
  // same base while the read runs gets the same read. client is the client of the usage job that needs the read.
  const freshBase = useCallback(
    (used: OpenBase, client: ApiClient = api): Promise<ReadAgain> => {
      // A base that is no longer the open base, or that a save with an unknown outcome retired, gets no read.
      if (editBaseRef.current !== used || retired.current.has(used)) return Promise.resolve({ kind: "changed" });
      const known = fresh.current.get(used);
      if (known !== undefined) return Promise.resolve(known === null ? { kind: "read", base: used } : { kind: "read", base: used, source: known });
      const running = reads.current.get(used);
      if (running) return running;
      const identity = session.identity;
      const isCurrent = () => mounted.current && session.current() === identity && editBaseRef.current === used && !retired.current.has(used);
      // True while the read makes its own result the base, so its own change of the base does not end it.
      let replacing = false;
      let watcher = () => {};
      const changed = new Promise<ReadAgain>((resolve) => {
        // A retire of another base leaves this read as it is.
        watcher = () => {
          if (!replacing && !isCurrent()) resolve({ kind: "changed" });
        };
      });
      watchers.current.add(watcher);
      const read = (async (): Promise<ReadAgain> => {
        let result: Awaited<ReturnType<typeof getQuestionSet>>;
        try {
          result = await getQuestionSet(client, used.schemeId, "saved");
        } catch (error) {
          if (error instanceof StaleSessionError || !isCurrent()) return { kind: "changed" };
          return { kind: "failed", detail: "" };
        }
        if (!result.ok && ended(result.kind)) {
          if (mounted.current) endedRef.current();
          return { kind: "changed" };
        }
        if (!isCurrent()) return { kind: "changed" };
        if (!result.ok) return { kind: "failed", detail: failureReason("", result.kind, result.status).trim() };
        const parsed = parseQuestionSet(result.data);
        if (!parsed.ok) return { kind: "failed", detail: TEXT.readAgainParse };
        const readAt = new Date().toISOString();
        const old = used.sources.find((item) => item.id === QUESTION_SET_SOURCE_ID);
        const source: Source = {
          id: QUESTION_SET_SOURCE_ID,
          name: old?.name ?? `Question set, ${VERSION_LABEL.saved}`,
          environment: identity.environment,
          path: `/questionsets/scheme/${used.schemeId}/saved`,
          readAt,
          size: setSize(parsed.set),
          fields: isObject(result.data) ? fieldNames(result.data) : [],
        };
        if (sameJson(result.data, used.raw)) {
          fresh.current.set(used, source);
          return { kind: "read", base: used, source };
        }
        replacing = true;
        const next = replaceBase(used, parsed.set, result.data);
        replacing = false;
        if (!next) return { kind: "changed" };
        fresh.current.set(next, source);
        return { kind: "read", base: next, source };
      })();
      const outcome = Promise.race([read, changed]);
      reads.current.set(used, outcome);
      void outcome.then((value) => {
        watchers.current.delete(watcher);
        // A read that did not give a base can run again on the next call.
        if (value.kind !== "read") reads.current.delete(used);
      });
      return outcome;
    },
    [api, session, replaceBase],
  );

  // "Start" in the subject bar: no scheme is open after it. A later reply of an earlier open is dropped.
  // A retired base stays retired.
  const clear = useCallback(() => {
    latest.current += 1;
    openNow.current = undefined;
    setSubject(undefined);
    setStatus("opening");
    setOpenedSet(undefined);
    changeBase(undefined);
  }, [changeBase]);

  const openChoice = useCallback(() => openNow.current, []);

  // A count that changes with each open and each clear, so that a chat turn can tell its own open from an open by hand.
  const openCount = useCallback(() => latest.current, []);

  // Stop the open in progress. The chip then shows "Not opened", and a click on the version opens the scheme again.
  const cancelOpen = useCallback(() => {
    if (!mounted.current || openNow.current !== undefined) return;
    latest.current += 1;
    setStatus("failed");
    stop("Load", loopIssue("Load", TEXT.cancelled), []);
  }, [stop]);

  return { subject, status, openChoice, openCount, cancelOpen, openedSet, editBase, currentBase, isOpenBase, isRetired, retireBase, replaceBase, freshBase, open, changeVersion, clear };
}
