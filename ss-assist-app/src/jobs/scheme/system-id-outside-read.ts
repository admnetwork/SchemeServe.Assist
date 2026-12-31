import type { ApiClient, ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getEmailTemplate, getEmailTemplateIds } from "../../client/email-templates";
import { getDocumentTemplates, getEndorsement, getEndorsementRecords, readTemplate } from "../../client/library";
import { getDraftRating, getRating, listDraftRatingIds, listRatingIds } from "../../client/ratings";
import { getRules } from "../../client/rules";
import { ratingItemsOf } from "../../domain/bundle/rating-lookups";
import { parseRatingRead } from "../../domain/change/rating-names";
import { UNREAD_TEMPLATE_TEXT } from "../../domain/bundle/templates";
import type { QuestionSet } from "../../domain/question-set/types";
import {
  findSystemIdReferences,
  templateFileTexts,
  type DocumentTemplateRecord,
  type EmailTemplateRecord,
  type EndorsementRecord,
  type OutsideReads,
  type PlaceRead,
  type RatingRecord,
  type RecordNotRead,
} from "../../domain/change/system-id-references";
import type { EnvironmentName } from "../../domain/environments";
import { parseRules } from "../../domain/rules/parse";
import { failureReason } from "../text";

// The read of the places outside the question set for a system id change, slice 15 Task 3. Plan:
// docs/specs/doing/slice-15-system-id-change-plan.md, Task 3. It uses the existing reads: the rules list of slice 3
// (getRules, parseRules), the ratings of slice 10 Task 17 (listRatingIds, getRating, ratingItemsOf), and the endorsement
// library and the document templates of slice 7 (getEndorsementRecords, getDocumentTemplates, readTemplate). It adds the
// draft ratings and the email templates. Each call is a GET with the session of the browser. The template file read goes
// to Azure storage with no token and no cookie (client/library.ts, readTemplate).
// A failed read gives the place as not read, with the reason. The finder then reports it, and the proposal blocks the
// save, because Assist cannot check that place. For the document templates, the proposal gives a warning (Task 11).
// The reads stay in memory only. Nothing here writes to browser storage.

export const OUTSIDE_READ_TEXT = {
  rules: "Assist could not read the rules of the scheme from SchemeServe.",
  rulesShape: "SchemeServe sent a rule in a form that Assist does not expect.",
  ratings: "Assist could not read the ratings of the scheme from SchemeServe.",
  draftRatings: "Assist could not read the draft ratings of the scheme from SchemeServe.",
  ratingShape: "SchemeServe sent the rating in a form that Assist does not expect.",
  endorsements: "Assist could not read the endorsement library of the scheme from SchemeServe.",
  endorsementsIncomplete: "Assist could not read every endorsement of the scheme. SchemeServe reported more endorsements than Assist could read.",
  // Administrators can probably not read the email templates (Nic, 2026-12-16). The block then stays.
  emailTemplates: "Assist could not read the email templates. Your role may not have access to email templates.",
  emailTemplatesIncomplete: "Assist could not read every email template of the scheme. SchemeServe reported more email templates than Assist could read.",
  templates: "Assist could not read the document templates of the scheme from SchemeServe.",
  templatesIncomplete: "Assist could not read every document template of the scheme. SchemeServe reported more templates than Assist could read.",
  stopped: "The read stopped before it was complete.",
} as const;

type Failure = { ok: false; kind: ApiFailureKind | "dropped" | "stopped" | "incomplete"; status?: number };

function notRead<T>(base: string, failure: Failure): PlaceRead<T> {
  if (failure.kind === "dropped" || failure.kind === "stopped") return { status: "not-read", reason: `${base} ${OUTSIDE_READ_TEXT.stopped}` };
  if (failure.kind === "incomplete") return { status: "not-read", reason: base };
  return { status: "not-read", reason: failureReason(base, failure.kind, failure.status) };
}

function placeRead<T>(records: T[], unread: RecordNotRead[]): PlaceRead<T> {
  return unread.length === 0 ? { status: "read", records } : { status: "read", records, notRead: unread };
}

function textOf(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function isNotFound(result: { ok: false; kind: string; status?: number }): boolean {
  return result.kind === "http" && result.status === 404;
}

async function readRules(api: ApiClient, schemeId: number): Promise<OutsideReads["rules"]> {
  const list = await getRules(api, schemeId);
  if (!list.ok) return notRead(OUTSIDE_READ_TEXT.rules, list);
  const parsed = parseRules(list.data);
  if (parsed.problems.length > 0) return { status: "not-read", reason: OUTSIDE_READ_TEXT.rulesShape };
  return { status: "read", records: parsed.rules };
}

// The ratings, then the draft ratings. A rating that SchemeServe did not find (404) was deleted after the list read.
async function readRatings(api: ApiClient, schemeId: number, isCurrent: () => boolean): Promise<OutsideReads["ratings"]> {
  const records: RatingRecord[] = [];
  const unread: { recordId: number; reason: string }[] = [];
  const live = await listRatingIds(api, schemeId, isCurrent);
  if (!live.ok) return notRead(OUTSIDE_READ_TEXT.ratings, live);
  const drafts = await listDraftRatingIds(api, schemeId, isCurrent);
  if (!drafts.ok) return notRead(OUTSIDE_READ_TEXT.draftRatings, drafts);
  const all = [...live.data.map((id) => ({ id, draft: false })), ...drafts.data.map((id) => ({ id, draft: true }))];
  for (const { id, draft } of all) {
    if (!isCurrent()) return notRead(OUTSIDE_READ_TEXT.ratings, { ok: false, kind: "stopped" });
    const result = draft ? await getDraftRating(api, id) : await getRating(api, id);
    if (!result.ok) {
      if (isNotFound(result)) continue;
      return notRead(draft ? OUTSIDE_READ_TEXT.draftRatings : OUTSIDE_READ_TEXT.ratings, result);
    }
    const items = ratingItemsOf(result.data);
    if (items === undefined) {
      unread.push({ recordId: id, reason: OUTSIDE_READ_TEXT.ratingShape });
      continue;
    }
    // Slice 15 Task 8: the ratings step rebuilds a live rating from its full read. A rating with no full read blocks
    // its change (rating-names.ts).
    const read = draft ? undefined : parseRatingRead(result.data);
    records.push({ ratingId: id, draft, items, ...(read && read.ratingId === id ? { read } : {}) });
  }
  return placeRead(records, unread);
}

async function readEndorsements(api: ApiClient, schemeId: number, isCurrent: () => boolean): Promise<OutsideReads["endorsements"]> {
  const library = await getEndorsementRecords(api, schemeId, isCurrent);
  if (!library.ok) return notRead(OUTSIDE_READ_TEXT.endorsements, library);
  if (library.data.items.length !== library.data.reported) return { status: "not-read", reason: OUTSIDE_READ_TEXT.endorsementsIncomplete };
  const records = library.data.items.map((item): EndorsementRecord => ({ endorsementLibId: item.endorsementLibId as number, title: textOf(item.title), body: textOf(item.body) }));
  return { status: "read", records };
}

async function readEmailTemplates(api: ApiClient, schemeId: number, isCurrent: () => boolean): Promise<OutsideReads["emailTemplates"]> {
  const list = await getEmailTemplateIds(api, schemeId, isCurrent);
  if (!list.ok) return notRead(OUTSIDE_READ_TEXT.emailTemplates, list);
  if (list.data.items.length !== list.data.reported) return { status: "not-read", reason: OUTSIDE_READ_TEXT.emailTemplatesIncomplete };
  const records: EmailTemplateRecord[] = [];
  for (const id of list.data.items) {
    if (!isCurrent()) return notRead(OUTSIDE_READ_TEXT.emailTemplates, { ok: false, kind: "stopped" });
    const result = await getEmailTemplate(api, id);
    if (!result.ok) {
      if (isNotFound(result)) continue;
      return notRead(OUTSIDE_READ_TEXT.emailTemplates, result);
    }
    // A default template of SchemeServe has MasterAccountId 0 (EA/BLL/EmailTemplateTranslationService.cs:18, :35).
    const systemTemplate = result.data.masterAccountId === 0 || result.data.isDefaultSystemTemplate === true;
    records.push({
      emailTemplateId: id,
      subject: textOf(result.data.subject),
      body: textOf(result.data.body),
      bodyJson: textOf(result.data.bodyJson),
      ...(systemTemplate ? { systemTemplate: true } : {}),
    });
  }
  return { status: "read", records };
}

// Each template of the list by id, with its file. A template that SchemeServe did not find, or that has no file, holds
// no token. Each other template that Assist cannot read is a record that is not read.
async function readDocumentTemplates(api: ApiClient, send: FetchLike, schemeId: number, environment: EnvironmentName, isCurrent: () => boolean): Promise<OutsideReads["documentTemplates"]> {
  const list = await getDocumentTemplates(api, schemeId, isCurrent);
  if (!list.ok) return notRead(OUTSIDE_READ_TEXT.templates, list);
  if (list.data.items.length !== list.data.reported) return { status: "not-read", reason: OUTSIDE_READ_TEXT.templatesIncomplete };
  const records: DocumentTemplateRecord[] = [];
  const unread: RecordNotRead[] = [];
  for (const item of list.data.items) {
    const id = item.documentTemplateId;
    const result = await readTemplate(api, send, id, environment, isCurrent);
    if (!result.ok) return notRead(OUTSIDE_READ_TEXT.templates, result);
    const { data } = result;
    if (data === "not-found" || data === "no-file") continue;
    if (typeof data === "string") {
      unread.push({ recordId: id, name: item.name, reason: UNREAD_TEMPLATE_TEXT[data] });
      continue;
    }
    const file = templateFileTexts(data.file.fileExtension, data.file.bytes);
    if (file.ok) records.push({ documentTemplateId: id, name: item.name, texts: file.texts });
    else unread.push({ recordId: id, name: item.name, reason: file.reason });
  }
  return placeRead(records, unread);
}

// Read each place outside the set, one read at a time. Assist reads no rates: see system-id-references.ts.
export async function readOutsidePlaces(
  api: ApiClient,
  send: FetchLike,
  schemeId: number,
  environment: EnvironmentName,
  isCurrent: () => boolean = () => true,
): Promise<OutsideReads> {
  const rules = await readRules(api, schemeId);
  const ratings = await readRatings(api, schemeId, isCurrent);
  const endorsements = await readEndorsements(api, schemeId, isCurrent);
  const emailTemplates = await readEmailTemplates(api, schemeId, isCurrent);
  const documentTemplates = await readDocumentTemplates(api, send, schemeId, environment, isCurrent);
  return { rules, ratings, endorsements, emailTemplates, documentTemplates };
}

// The single read of each endorsement that names an old system id, slice 15 Task 9. The endorsement step compares
// GET /endorsements/{id} with the planned text before. The list read goes through a table with Title VARCHAR(4000)
// (EndorsementsApi/DAL/EndorsementLibsDb.cs:141-160), so its text can differ from the single read. So the plan takes
// the title and the body of each endorsement that the finder flags from the single read. set is the set before the
// changes, and systemIds the old system ids. Assist reads no other endorsement. A failed single read gives the
// endorsements as not read, so the proposal blocks the save. An endorsement that SchemeServe no longer has is dropped.
export async function readFlaggedEndorsements(
  api: ApiClient,
  set: QuestionSet,
  systemIds: readonly string[],
  outside: OutsideReads,
  isCurrent: () => boolean = () => true,
): Promise<OutsideReads> {
  const read = outside.endorsements;
  if (read.status !== "read") return outside;
  const none = { status: "read", records: [] } as const;
  const found = findSystemIdReferences(set, systemIds, { rules: none, ratings: none, endorsements: read, emailTemplates: none, documentTemplates: none });
  const flagged = new Set(found.references.map((reference) => reference.recordId));
  if (flagged.size === 0) return outside;
  const records: EndorsementRecord[] = [];
  for (const record of read.records) {
    if (!flagged.has(record.endorsementLibId)) {
      records.push(record);
      continue;
    }
    if (!isCurrent()) return { ...outside, endorsements: notRead(OUTSIDE_READ_TEXT.endorsements, { ok: false, kind: "stopped" }) };
    const result = await getEndorsement(api, record.endorsementLibId);
    if (!result.ok) {
      if (isNotFound(result)) continue;
      return { ...outside, endorsements: notRead(OUTSIDE_READ_TEXT.endorsements, result) };
    }
    records.push({ endorsementLibId: record.endorsementLibId, title: textOf(result.data.title), body: textOf(result.data.body) });
  }
  return { ...outside, endorsements: { ...read, records } };
}
