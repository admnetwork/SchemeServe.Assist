import type { ApiClient } from "../../client/api";
import { listDataLookups, readLookupPage } from "../../client/data-lookups";
import { offeredLookups } from "../../domain/change/lookups";
import { isNotesLookupName } from "../../domain/notes/table";
import { listSchemeInsurers } from "../../client/insurers";
import { getEndorsementRecords } from "../../client/library";
import { getRating, listRatings } from "../../client/ratings";
import { chatReads, readClientOf, readOnlyApi } from "../../client/read-client";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import type { Session } from "../../client/session";
import { sessionLog } from "../../client/session-log";
import { writeCount } from "../../client/write-count";
import { NOTES_LOOKUP, type ChatPorts, type ChatReads, type ChatState, type ChatViews, type LookupRows, type ReadResult, type SchemeNotes, type SchemeRules } from "../../domain/chat/tool";
import { plainText } from "../plain-text";
import { loadNotes } from "../../jobs/notes/save-note";
import { loadRules } from "../../jobs/rules/useRules";
import { pageWork } from "../synthetic/page-work";
import { isOtherAccount, schemeInsurerIds } from "../../jobs/scheme/useOpenScheme";

// The reads of the chat tools (slice 13 Task 13): the reads of read-client.ts, and the reads that use code of the views.
// Each one goes through a client that refuses a write. read-client.test.ts checks that no read of this file reaches a write.

// The answers of the reads of one run of a turn. The tools of one run often need the same rules, and one load of the
// rules is many calls. The store lives in page memory, and useChat makes a new one for each run.
export type ReadStore = Map<string, { stamp: string; answer: unknown }>;

export const newReadStore = (): ReadStore => new Map();

type Options = {
  // The client of the usage job.
  client: ApiClient;
  session: Session;
  store: ReadStore;
  // The state of the page now.
  state: () => ChatState;
  views: ChatViews;
  // False when nobody needs the answer. A read of many calls then stops.
  isCurrent: () => boolean;
};

type ReadOptions = Omit<Options, "views">;

// The rules as the rules view reads them. The scheme record gives the insurer ids. Without it, the load says that it
// did not read the insurers.
async function rulesOf(api: ApiClient, reads: Pick<ChatReads, "getScheme">, { session, isCurrent }: ReadOptions, schemeId: number): Promise<ReadResult<SchemeRules>> {
  const record = await reads.getScheme(schemeId);
  if (!record.ok && (record.kind === "session-ended" || record.kind === "signed-out")) return record;
  const insurerIds = record.ok ? schemeInsurerIds(record.data) : null;
  // loadRules uses the id, the insurers, and the account only. No other part of the page gets this object.
  const outcome = await loadRules(api, session.identity, { schemeId, name: "", insurerIds, openId: "", otherAccount: !record.ok || isOtherAccount(record.data, session.identity.accountId) }, isCurrent);
  if (outcome.kind === "loaded") return { ok: true, data: outcome.data };
  if (outcome.kind === "failed") return { ok: false, ...(outcome.failure ?? { kind: "unexpected" }) };
  return { ok: false, kind: outcome.kind };
}

// Use a good answer again while no scheme opened and no write of the session started or ended since the read began. A read
// that failed is not kept. A turn that ended sends no new read.
function reuse<Args extends unknown[], T>(name: string, read: (...args: Args) => Promise<ReadResult<T>>, { store, session, state, isCurrent }: ReadOptions) {
  const stampNow = () => `${state().openId ?? 0} ${writeCount(session)}`;
  return async (...args: Args): Promise<ReadResult<T>> => {
    const key = JSON.stringify([name, ...args]);
    const stamp = stampNow();
    const kept = store.get(key);
    // The key holds the name and the arguments of the read, so the answer has the type of this read.
    if (kept?.stamp === stamp) return kept.answer as ReadResult<T>;
    if (!isCurrent()) return { ok: false, kind: "stopped" };
    const answer = await read(...args);
    if (answer.ok && stampNow() === stamp) store.set(key, { stamp, answer });
    return answer;
  };
}

// The reads alone. The generator panel uses them too, so the panel and the chat read a scheme in the same way.
export function pageReads(options: ReadOptions): ChatReads {
  const { client, isCurrent } = options;
  const api = readOnlyApi(client);
  const reads = chatReads(readClientOf(client));
  const getScheme = reuse("getScheme", reads.getScheme, options);
  return {
    findSchemes: reads.findSchemes,
    getScheme,
    getQuestionSet: reuse("getQuestionSet", reads.getQuestionSet, options),
    loadRules: reuse("loadRules", (schemeId: number) => rulesOf(api, { getScheme }, options, schemeId), options),
    listEndorsements: reuse("listEndorsements", (schemeId: number) => getEndorsementRecords(api, schemeId, isCurrent), options),
    listLookups: reuse("listLookups", () => lookupsOf(api, isCurrent), options),
    getLookupRows: reuse("getLookupRows", (id: number, skip: number, size: number) => rowsOf(api, id, skip, size), options),
    listRatings: reuse("listRatings", (schemeId: number) => listRatings(api, schemeId, isCurrent), options),
    getRating: reuse("getRating", (id: number) => getRating(api, id), options),
    listInsurers: reuse("listInsurers", (schemeId: number) => listSchemeInsurers(api, schemeId, isCurrent), options),
    listRiskGroups: reuse("listRiskGroups", (schemeId: number) => listSchemeRiskGroups(api, schemeId), options),
    loadNotes: reuse("loadNotes", (schemeId: number) => notesOf(api, schemeId), options),
  };
}

// The notes of a scheme are in a lookup, and the chat can read them only as notes.
async function lookupsOf(api: ApiClient, isCurrent: () => boolean) {
  const read = await listDataLookups(api, isCurrent);
  return read.ok ? { ...read, data: offeredLookups(read.data) } : read;
}

async function notesOf(api: ApiClient, schemeId: number): Promise<ReadResult<SchemeNotes>> {
  const read = await loadNotes(api, schemeId);
  if (read.ok) return { ok: true, data: { notes: read.notes, warning: read.warning } };
  return { ok: false, ...(read.failure ?? { kind: "bad-notes-lookup" }) };
}

// An id can also name the notes lookup of a scheme, so the name of each answer counts.
async function rowsOf(api: ApiClient, id: number, skip: number, size: number): Promise<ReadResult<LookupRows>> {
  const read = await readLookupPage(api, id, skip, size);
  return read.ok && isNotesLookupName(read.data.displayName) ? { ok: false, kind: NOTES_LOOKUP } : read;
}

export function chatPorts(options: Options): ChatPorts {
  const { views, session, isCurrent } = options;
  return { views, log: () => sessionLog(session), plainText, work: { ...pageWork, stopped: () => !isCurrent() }, reads: pageReads(options) };
}
