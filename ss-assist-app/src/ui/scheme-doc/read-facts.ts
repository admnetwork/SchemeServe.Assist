import type { ApiClient, ApiResult, CallOptions } from "../../client/api";
import { listDataLookups } from "../../client/data-lookups";
import { listSchemeInsurers } from "../../client/insurers";
import { getDocumentTemplates, getEndorsementRecords } from "../../client/library";
import { getRating, listRatings } from "../../client/ratings";
import { readOnlyApi } from "../../client/read-client";
import { ReadStoppedError } from "../../client/retry";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import { getInsurer, getRules, insurerName } from "../../client/rules";
import { getQuestionSet } from "../../client/schemes";
import { lookupIdsOfSet } from "../../domain/bundle/scheme";
import type { OpenScheme, ReadResult } from "../../domain/chat/tool";
import { READS_AT_ONCE } from "../../domain/chat/tools/search";
import type { EnvironmentName } from "../../domain/environments";
import { insurersToRead, schemeFacts } from "../../domain/scheme-doc/facts";
import type { FactReads, NotesRead, SchemeFacts } from "../../domain/scheme-doc/types";
import { plainText } from "../plain-text";

// The reads of the scheme facts (slice 13 Task 30), with GET only. No read goes to a model or to browser storage.
//
// The pages of each list. ../SchemeServe.Core at 8274e3ec7. A page has 100 items at most
// (SchemeServe.Libs/SchemeServe.Core.Data/DataStructures/PageOptions.cs:25, :37). The client functions read every page.
// - Pages: insurers (InsurersApi/Controllers/InsurersController.cs:36-37), endorsements
//   (EndorsementsApi/Controllers/EndorsementsController.cs:35-36), document templates
//   (DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:49), data lookups
//   (DataLookupsApi/Controllers/DataLookupsController.cs:57-58).
// - Pages of schemes, not of ratings: ratings (RatingsApi/Controllers/RatingsController.cs:77-83). The one scheme has every
//   rating.
// - No pages: rules (RulesApi/Controllers/RulesController.cs:28-29), risk groups
//   (RiskGroupsApi/Controllers/RiskGroupsController.cs:43-46).

// The read of the notes lookup of a scheme: readNotesLookup of ../notes/save-note.ts. It must use api for each call, because api holds the limit and the cancel.
export type ReadNotesLookup = (api: ApiClient, schemeId: number, isCurrent: () => boolean) => Promise<NotesRead>;

// done and total count the lists and the ratings. part names the last one that ended. total goes up when Assist knows how many ratings the scheme has.
export type FactsProgress = Readonly<{ done: number; total: number; part: string }>;

export type FactsOptions = {
  // The client of the usage job. A client of pacedReads (client/retry.ts) also works, for a scheme with many ratings.
  client: ApiClient;
  environment: EnvironmentName;
  scheme: OpenScheme;
  readNotes: ReadNotesLookup;
  // False when nobody needs the facts: the person cancelled, another scheme or version opened, a write started, or the
  // session changed. The read then sends nothing more and gives no facts. So the facts never mix two schemes.
  isCurrent: () => boolean;
  onProgress?: (progress: FactsProgress) => void;
};

export type FactsOutcome = { kind: "read"; facts: SchemeFacts } | { kind: "cancelled" } | { kind: "session-ended" };

// The client of one read. It sends READS_AT_ONCE calls at one time at most, and it checks isCurrent before and after each
// call. After a 429 it sends nothing more, and each later call gets the same failure. stop() ends the calls that wait.
function limitedReads(client: ApiClient, isCurrent: () => boolean) {
  const api = readOnlyApi(client);
  const waiting: (() => void)[] = [];
  let open = 0;
  let refused: ApiResult<never> | undefined;
  let stopped = false;
  const state = { sessionEnded: false };
  const check = () => {
    if (stopped || !isCurrent()) throw new ReadStoppedError();
  };
  const send = async <T>(path: string, options?: CallOptions): Promise<ApiResult<T>> => {
    check();
    if (refused) return refused;
    const result = await api.get<T>(path, options);
    if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
      state.sessionEnded = true;
      throw new ReadStoppedError();
    }
    check();
    if (!result.ok && result.status === 429) refused = result;
    return result;
  };
  const get = async <T = unknown>(path: string, options?: CallOptions): Promise<ApiResult<T>> => {
    // A call that ends gives its place to the first call that waits, so open does not change then.
    if (open < READS_AT_ONCE) open += 1;
    else await new Promise<void>((resolve) => void waiting.push(resolve));
    try {
      return await send<T>(path, options);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else open -= 1;
    }
  };
  return { api: { ...api, get }, state, check, stop: () => void (stopped = true) };
}

const NOT_NEEDED = { ok: true, data: [] } as const;

export async function readSchemeFacts({ client, environment, scheme, readNotes, isCurrent, onProgress }: FactsOptions): Promise<FactsOutcome> {
  const { api, state, check, stop } = limitedReads(client, isCurrent);
  const { schemeId, version } = scheme;
  let done = 0;
  let total = 0;
  const step = async <T>(part: string, read: () => Promise<T>): Promise<T> => {
    total += 1;
    const answer = await read();
    done += 1;
    onProgress?.({ done, total, part });
    return answer;
  };
  // One read for each id. The limit of the client holds for them too.
  const each = async <T>(ids: readonly number[], part: string, read: (id: number) => Promise<ReadResult<T>>) =>
    new Map(await Promise.all(ids.map(async (id) => [id, await step(part, () => read(id))] as const)));

  const readRatings = async () => {
    const ratings = await step("the ratings", () => listRatings(api, schemeId, isCurrent));
    const entries = ratings.ok ? ratings.data : [];
    const ids = [...new Set(entries.map(({ ratingId }) => ratingId))];
    const [ratingRecords, riskGroups] = await Promise.all([
      each<unknown>(ids, "the ratings", (id) => getRating(api, id)),
      entries.some(({ riskGroupId }) => riskGroupId !== null) ? step("the names", () => listSchemeRiskGroups(api, schemeId)) : NOT_NEEDED,
    ]);
    return { ratings, ratingRecords, riskGroups };
  };
  const readSet = async () => {
    const questionSet = await step("the question set", () => getQuestionSet(api, schemeId, version));
    const needsNames = questionSet.ok && lookupIdsOfSet(questionSet.data).length > 0;
    return { questionSet, lookups: needsNames ? await step("the names", () => listDataLookups(api, isCurrent)) : NOT_NEEDED };
  };

  const readAt = new Date().toISOString();
  try {
    check();
    const [set, published, rules, insurers, endorsements, documents, ratings, notes] = await Promise.all([
      readSet(),
      version === "published" ? undefined : step("the question set", () => getQuestionSet(api, schemeId, "published")),
      step("the rules", () => getRules(api, schemeId)),
      step("the insurers", () => listSchemeInsurers(api, schemeId, isCurrent)),
      step("the endorsements", () => getEndorsementRecords(api, schemeId, isCurrent)),
      step("the documents", () => getDocumentTemplates(api, schemeId, isCurrent)),
      readRatings(),
      step("the notes", () => readNotes(api, schemeId, isCurrent)),
    ]);
    check();
    // readNotesLookup gives a result also when the session ends or the person cancels.
    // The check above excludes a cancel, so this is the end of the session.
    if (!notes.ok && notes.kind === "session-ended") {
      state.sessionEnded = true;
      throw new ReadStoppedError();
    }
    const reads = { scheme, environment, readAt, ...set, publishedSet: published ?? set.questionSet, rules, insurers, endorsements, documents, ...ratings, notes } satisfies Omit<FactReads, "otherInsurers">;
    const otherInsurers = await each<string>(insurersToRead(reads), "the names", async (id) => {
      const result = await getInsurer(api, id);
      return result.ok ? { ok: true, data: insurerName(result.data) ?? "" } : result;
    });
    check();
    return { kind: "read", facts: schemeFacts({ ...reads, otherInsurers }, plainText) };
  } catch (error) {
    stop();
    if (!(error instanceof ReadStoppedError)) throw error;
    return { kind: state.sessionEnded ? "session-ended" : "cancelled" };
  }
}
