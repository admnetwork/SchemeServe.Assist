import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiResult } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { listSchemeInsurers } from "../../client/insurers";
import { getQuestionSet, getQuestionSetById, listQuestionSetVersions, type PublishedVersion } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { diffSets, type DiffEntry } from "../../domain/change/diff";
import type { InsurerList } from "../../domain/change/insurers";
import type { DataLookup } from "../../domain/change/lookups";
import type { Source } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { QuestionSet } from "../../domain/question-set/types";
import { describeChange, type PlainChange } from "./plain-change";
import type { OpenBase } from "./scheme-edit-proposal";
import { ended, readInsurers, readLookups } from "./scheme-lists";
import { failureReason } from "../text";

// Compare two versions of the question set of the open scheme. Plan: docs/specs/done/slice-2-scheme-edit-plan.md,
// Task 18. Each SchemeServe call is a GET with the session of the browser. Nothing writes, and nothing here changes
// the open scheme or the base of a scheme edit. The sets and the diff stay in React state only.

// A version that the person can pick. "history" is an older published version from the version list.
export type VersionChoice = { kind: "saved" } | { kind: "published" } | { kind: "history"; version: PublishedVersion };

export const SAVED: VersionChoice = { kind: "saved" };
export const PUBLISHED: VersionChoice = { kind: "published" };

// The key of a choice, for the value of a select option.
export function versionKey(choice: VersionChoice): string {
  return choice.kind === "history" ? `history:${choice.version.questionSetId}` : choice.kind;
}

// "2026-11-02T16:40:00" gives "2026-11-02 16:40". Another form shows as Core gives it.
function dateText(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  return match ? `${match[1]} ${match[2]}` : value;
}

// "Saved", "Published", or "Published on 2026-11-02 16:40 (SchemeServe server time) by a.user". The time is the
// server time of SchemeServe, with no zone: Core writes DateTime.Now (QSA/DAL/QuestionSetDb.cs:38).
export function versionLabel(choice: VersionChoice): string {
  if (choice.kind === "saved") return "Saved";
  if (choice.kind === "published") return "Published";
  const { createdAt, createdBy, questionSetId } = choice.version;
  const when = createdAt === "" ? `Published version ${questionSetId}` : `Published on ${dateText(createdAt)} (SchemeServe server time)`;
  return createdBy === "" ? when : `${when} by ${createdBy}`;
}

export type VersionListState = { status: "reading" } | { status: "read"; published: PublishedVersion[]; unpublished: number } | { status: "failed" };

// One compare that finished. The diff and its plain words are made once, when the two reads finish, and not on each
// render.
export type Compared = {
  from: string;
  to: string;
  entries: DiffEntry[];
  plain: PlainChange;
  sources: Source[];
};

export type CompareState =
  | { status: "idle" }
  | { status: "reading" }
  // The reason is fixed text. A failed read gives no partial diff.
  | { status: "failed"; reason: string }
  | ({ status: "compared" } & Compared);

const TEXT = {
  unexpected: "Assist stopped because of an unexpected error.",
  shape: "SchemeServe sent it in a form that Assist does not expect.",
  otherScheme: "It belongs to another scheme.",
} as const;

function unreadable(label: string): string {
  return `Assist could not read the ${label} version from SchemeServe.`;
}

type ReadOutcome = { kind: "read"; set: QuestionSet; source: Source } | { kind: "failed"; reason: string } | { kind: "ended" };

// Read one version and parse it. An older version must belong to the open scheme.
async function readVersion(api: ApiClient, session: Session, schemeId: number, choice: VersionChoice, id: string): Promise<ReadOutcome> {
  const label = versionLabel(choice);
  const path = choice.kind === "history" ? `/questionsets/${choice.version.questionSetId}` : `/questionsets/scheme/${schemeId}/${choice.kind}`;
  const read: ApiResult<unknown> =
    choice.kind === "history" ? await getQuestionSetById(api, choice.version.questionSetId) : await getQuestionSet(api, schemeId, choice.kind);
  if (!read.ok) {
    if (ended(read.kind)) return { kind: "ended" };
    return { kind: "failed", reason: failureReason(unreadable(label), read.kind, read.status) };
  }
  const parsed = parseQuestionSet(read.data);
  if (!parsed.ok) return { kind: "failed", reason: `${unreadable(label)} ${TEXT.shape}` };
  if (choice.kind === "history" && parsed.set.schemeId !== schemeId) return { kind: "failed", reason: `${unreadable(label)} ${TEXT.otherScheme}` };
  const summary = summarizeQuestionSet(parsed.set);
  const source: Source = {
    id,
    name: `Question set, ${label}`,
    environment: session.identity.environment,
    path,
    readAt: new Date().toISOString(),
    size: { pages: summary.pages, questions: summary.questions, "risk groups": summary.riskGroups },
  };
  return { kind: "read", set: parsed.set, source };
}

// The lookups and the insurers of the scheme name a lookup and an insurer in the plain words. The open of a Saved set reads
// them. With no such base, as with Published open, the compare reads them. Without them, the plain words show the id with a note.
async function namesOf(base: OpenBase | undefined, schemeId: number, api: ApiClient, isCurrent: () => boolean): Promise<{ lookups?: readonly DataLookup[]; insurers?: InsurerList } | "session-ended"> {
  try {
    const own = base?.schemeId === schemeId ? base : undefined;
    const [lookups, insurers] = await Promise.all([own?.lookups ?? readLookups(api, isCurrent), own?.insurers ?? readInsurers(() => listSchemeInsurers(api, schemeId, isCurrent))]);
    if (lookups === "session-ended" || insurers === "session-ended") return "session-ended";
    return { lookups: lookups.ok ? lookups.list : undefined, insurers };
  } catch {
    return {};
  }
}

// The set fields that name the record, not its content. Each version has its own values, so the compare leaves them
// out. Core sets them from the template (QSA/BLL/QuestionSetSerializerService.cs:127-130). questionSetId is the id of
// the published record, and Core leaves it out of the JSON when it is 0, as for the saved file
// (QSA/Models/QuestionSets/QuestionSet.cs:14-17). diffSets keeps them for the proposal and the read-back.
const RECORD_FIELDS: ReadonlySet<string> = new Set(["questionSetId", "schemeId", "masterAccountId"]);

function isRecordField(entry: DiffEntry): boolean {
  return entry.path.level === "set" && entry.path.field !== null && RECORD_FIELDS.has(entry.path.field);
}

// The diff of the two sets and its plain words, without the record fields.
// IPT and the policy fee: on each read, Core replaces the default rate of IPT and the default result of PolicyFee on a
// calculation page with the scheme's current rates (UpdateIPTAndPolicyFeeToSchemeRate, QSA/DAL/QuestionSetsData.cs:273-342:
// the rates read at :291-292, the question names from QSA/DAL/QuestionsDb.cs:157-167, the replace at :326-340).
// It does this only for a master user (:285-288). So every version shows the current values, and the compare cannot
// show a change to them. The view says so.
// The lines about the effects of a removed question describe a change still to apply, so describeChange does not
// make them here.
export function compareSets(before: QuestionSet, after: QuestionSet, names: { lookups?: readonly DataLookup[]; insurers?: InsurerList }) {
  const entries = diffSets(before, after).filter((entry) => !isRecordField(entry));
  const plain = describeChange({ entries, before, after, ...names, removeEffects: false });
  return { entries, plain };
}

export type PickedVersions = { from: string; to: string; n: number };

type CompareOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The base of a scheme edit, with Saved open. The compare reads its lookups and insurers only. It never changes it.
  base?: OpenBase;
};

export function useCompareVersions({ session, fetch, onSessionEnded, base }: CompareOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [schemeId, setSchemeId] = useState<number | undefined>(undefined);
  const [list, setList] = useState<VersionListState>({ status: "reading" });
  const [state, setState] = useState<CompareState>({ status: "idle" });
  // The versions that a tool of the chat compares, for the two controls. n is new for each start. A start by hand clears it.
  const [picked, setPicked] = useState<PickedVersions | undefined>(undefined);
  // Only the last list read and the last compare count. A late reply of an earlier one is dropped.
  const listRun = useRef(0);
  const run = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const baseRef = useRef(base);
  baseRef.current = base;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listRun.current += 1;
      run.current += 1;
    };
  }, []);

  // Start a compare of the versions of a scheme. Each start reads the version list again, so the list holds a version
  // that a publish made after the last start. It clears the last result. It gives the list, or undefined when a later start
  // or the end of the session dropped it. A tool of the chat gives the client of its usage job and the versions that it compares.
  const start = useCallback(
    (id: number, client: ApiClient = api, versions?: Omit<PickedVersions, "n">): Promise<VersionListState | undefined> => {
      const request = ++listRun.current;
      // A compare that is still reading is dropped.
      run.current += 1;
      setSchemeId(id);
      setList({ status: "reading" });
      setState({ status: "idle" });
      setPicked(versions && { ...versions, n: request });
      const identity = session.identity;
      const current = () => mounted.current && request === listRun.current && session.current() === identity;
      const give = (next: VersionListState): VersionListState => {
        setList(next);
        return next;
      };
      return listQuestionSetVersions(client, id)
        .then((read) => {
          if (!read.ok && ended(read.kind)) {
            if (mounted.current) endedRef.current();
            return undefined;
          }
          if (!current()) return undefined;
          return give(read.ok ? { status: "read", published: read.data.published, unpublished: read.data.unpublished } : { status: "failed" });
        })
        .catch((error: unknown) => {
          if (error instanceof StaleSessionError || !current()) return undefined;
          return give({ status: "failed" });
        });
    },
    [api, session],
  );

  // Read the two versions, then diff them once. It gives the state that the view shows, or undefined when nothing ran or a
  // later compare replaced it. A tool of the chat gives the client of its usage job.
  const compare = useCallback(
    async (from: VersionChoice, to: VersionChoice, client?: ApiClient): Promise<CompareState | undefined> => {
      // Two picks of the same version send no read.
      if (schemeId === undefined || versionKey(from) === versionKey(to)) return undefined;
      const request = ++run.current;
      const identity = session.identity;
      const current = () => mounted.current && request === run.current && session.current() === identity;
      const give = (next: CompareState): CompareState => {
        setState(next);
        return next;
      };
      setState({ status: "reading" });
      try {
        const [before, after] = await Promise.all([
          readVersion(client ?? api, session, schemeId, from, "compare-from"),
          readVersion(client ?? api, session, schemeId, to, "compare-to"),
        ]);
        if (before.kind === "ended" || after.kind === "ended") {
          if (mounted.current) endedRef.current();
          return undefined;
        }
        if (!current()) return undefined;
        // The reason of the first failed read. No diff shows.
        if (before.kind === "failed") return give({ status: "failed", reason: before.reason });
        if (after.kind === "failed") return give({ status: "failed", reason: after.reason });
        const names = await namesOf(baseRef.current, schemeId, client ?? api, current);
        if (names === "session-ended") {
          if (mounted.current) endedRef.current();
          return undefined;
        }
        if (!current()) return undefined;
        const { entries, plain } = compareSets(before.set, after.set, names);
        return give({ status: "compared", from: versionLabel(from), to: versionLabel(to), entries, plain, sources: [before.source, after.source] });
      } catch (error) {
        if (error instanceof StaleSessionError || !current()) return undefined;
        return give({ status: "failed", reason: TEXT.unexpected });
      }
    },
    [api, session, schemeId],
  );

  return { schemeId, list, state, picked, start, compare };
}
