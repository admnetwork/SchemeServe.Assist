import { NOT_SENT_FAILURES, type ApiClient, type ApiFailureKind } from "../../client/api";
import { createEndorsement, getEndorsementRecords, type EndorsementCreateBody } from "../../client/library";
import type { CreateResult } from "../../client/write-issues";
import { ANY_INSURER } from "../../domain/build/endorsements/file";
import type { EndorsementToCreate, TargetInsurer } from "../../domain/build/endorsements/load";
import { normaliseHtml } from "../../domain/build/endorsements/markdown";
import { ENVIRONMENTS, type EnvironmentName } from "../../domain/environments";
import type { Proposal, ReadBackRow, Source } from "../../domain/proposal";
import type { StepFn, StepOutcome } from "../useConfirm";
import { plural } from "../text";

// The write and the read-back of an endorsement load, slice 11 Task 4. Spec: docs/specs/doing/
// slice-11-build-from-specification.md, "Load", step 5. Plan: Task 4.
// The proposal has one step: create each endorsement of the review (LoadReview.toCreate). Only the person's Confirm runs
// it, through the step runner of the workspace (useConfirm.ts). The step uses the rules of the endorsement step of the
// slice 7 import (src/ui/bundle/import-steps.ts, endorsementsStep):
// 1. Read the library of the scheme once, at the start. The review data can be stale (Task 3 review), so an endorsement
//    of the same identifier and insurer on the scheme now stops the step before any write.
// 2. Check each body before any write: the scheme id is the open scheme, and the insurer is 0 or an insurer of the
//    scheme from a read of this session. The file holds no id, so no source id can reach a body.
// 3. Create each one in order. Each create waits writeGapMs from the last create. A write is never sent again.
// 4. A failure stops the step. A 400 or a create that the client did not send leaves nothing on the scheme. After any
//    other failure, the create may have landed: Assist reads the library again for the identifier and the insurer, and
//    keeps an endorsement that it finds and that this run did not create and the first read did not hold.
// 5. Read the library back once, and compare the identifier, the title, the type, the body, and the insurer of each
//    created endorsement. The body compare uses normaliseHtml. Another endorsement of a created key that this run did
//    not create fails the step: it appeared on the scheme during the run.
// The before and after values come from the review and the record, never from model text.

export const ENDORSEMENT_STEP_TEXT = {
  live: "Live is read-only. Assist sent nothing.",
  libraryUnreadable: (failure: string) => `Assist could not read the endorsement library of the scheme at Confirm. ${failure} Assist sent nothing.`.trim(),
  libraryIncomplete: "Assist could not read the whole endorsement library of the scheme at Confirm. SchemeServe gave fewer endorsements than it counted. Assist sent nothing.",
  changed: (identifier: string, id: number) =>
    `The scheme now has an endorsement ${identifier} for the same insurer (id ${id}), which the review did not show. Assist sent nothing. Load the file again.`,
  badInsurer: (identifier: string, insurerId: number) => `The insurer ${insurerId} of ${identifier} is not an insurer of the scheme. Assist sent nothing.`,
  twice: (identifier: string) => `The endorsement ${identifier} is on the list twice for the same insurer. Assist sent nothing.`,
  notSentCreate: (identifier: string, failure: string) => `Assist did not send the create of ${identifier}. ${failure}`,
  unconfirmed: (identifier: string, failure: string) => `SchemeServe did not confirm the create of ${identifier}. ${failure}`,
  found: (identifier: string, id: number) => `An endorsement ${identifier} is now on the scheme, id ${id}. Assist kept it and did not create it again.`,
  noneFound: (identifier: string) => `Assist found no new endorsement ${identifier} on the scheme.`,
  many: (identifier: string, count: number) => `The scheme has ${count} new endorsements ${identifier} for the same insurer. Check them.`,
  incomplete: "SchemeServe gave fewer endorsements than it counted.",
  rereadFailed: (identifier: string) => `Assist could not read the library again. The endorsement ${identifier} may be on the scheme.`,
  notSent: (identifiers: readonly string[]) => `Not sent: ${identifiers.join(", ")}.`,
  created: (items: readonly string[]) => `Created: ${items.join(", ")}.`,
  readBackFailed: (failure: string) => `Assist could not read the library back. ${failure} Check the endorsements of the scheme.`.trim(),
  missing: (identifier: string, id: number) => `The read-back has no endorsement ${identifier} with id ${id}.`,
  other: (identifier: string, id: number) =>
    `The scheme also has an endorsement ${identifier} for the same insurer, id ${id}, which this run did not create. It appeared during the run. Check the endorsements of the scheme.`,
  differs: (identifiers: readonly string[]) => `The read-back of ${identifiers.join(", ")} differs from the file.`,
} as const;

export type EndorsementField = "identifier" | "title" | "type" | "body" | "insurer";
export const ENDORSEMENT_FIELDS: readonly EndorsementField[] = ["identifier", "title", "type", "body", "insurer"];

// One endorsement that the run created. unknownOutcome marks one that Assist found after a create with no answer.
export type CreatedEndorsement = { identifier: string; title: string; insurerId: number; id: number; unknownOutcome?: true };
export type NotSentEndorsement = { identifier: string; title: string; insurerId: number };
export type ReadBackField = { field: EndorsementField; intended: unknown; readBack: unknown; same: boolean };
export type EndorsementReadBack = { identifier: string; id: number; found: boolean; fields: ReadBackField[] };

export type EndorsementLoadReport = {
  created: CreatedEndorsement[];
  // The endorsement whose create stopped the step, or the reason that the step sent nothing.
  failure?: { identifier?: string; reason: string };
  notSent: NotSentEndorsement[];
  readBack: EndorsementReadBack[];
  // Each endorsement of a created key that this run did not create.
  others: string[];
};

export type EndorsementLoadRunInput = {
  // The client for the creates. It never sends a write again.
  writes: ApiClient;
  // The client for the reads.
  reads: ApiClient;
  environment: EnvironmentName;
  // The open scheme.
  schemeId: number;
  toCreate: readonly EndorsementToCreate[];
  // The insurer ids of the scheme, from the read of this session. 0 (any insurer) is always allowed.
  insurerIds: readonly number[];
  // The wait from the last create before the next create. The default waits no time.
  writeGapMs?: number;
  // The time of the last create. The caller can share it between runs.
  lastWrite?: { at?: number };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
};

type Json = Record<string, unknown>;

export type EndorsementLoadProposalInput = {
  schemeId: number;
  schemeName: string;
  environment: EnvironmentName;
  accountId: number | string;
  loadId: number;
  toCreate: readonly EndorsementToCreate[];
  insurers: readonly TargetInsurer[];
  sources: Source[];
};

export function stepTitle(count: number): string {
  return `Create ${plural(count, "endorsement", "endorsements")}`;
}

function insurerName(insurerId: number, insurers: readonly TargetInsurer[]): string {
  if (insurerId === 0) return ANY_INSURER;
  return insurers.find((item) => item.id === insurerId)?.name ?? String(insurerId);
}

// The proposal of the load: one step that creates each endorsement of the review.
export function endorsementLoadProposal({ schemeId, schemeName, environment, accountId, loadId, toCreate, insurers, sources }: EndorsementLoadProposalInput): Proposal {
  const destination = { environment, base: ENVIRONMENTS[environment].base, accountId: String(accountId) };
  return {
    id: `endorsement-load:${environment}:${schemeId}:${loadId}`,
    title: `Load endorsements into ${schemeName}`,
    environment,
    accountId: String(accountId),
    context: { sources, notRead: [] },
    action: {
      method: { kind: "code" },
      coverage: toCreate.map((item) => ({ unit: `${item.identifier}: ${item.title}`, covered: true })),
      evidence: [],
      questions: [],
      issues: [],
    },
    change: {
      steps: [
        {
          n: 1,
          operation: "create",
          target: stepTitle(toCreate.length),
          destination,
          before: null,
          after: { endorsements: toCreate.map(({ identifier, title, type, insurerId }) => ({ identifier, title, type, insurer: insurerName(insurerId, insurers) })) },
          checks: [{ name: "Each insurer is an insurer of the scheme, or any insurer", passed: true }],
          included: true,
        },
      ],
    },
    result: null,
  };
}

function failureText(kind: ApiFailureKind | "invalid" | "dropped", status: number | undefined): string {
  if (kind === "http" && status !== undefined) return `SchemeServe returned status ${status}.`;
  if (kind === "network") return "Assist could not connect to SchemeServe.";
  if (kind === "timeout") return "SchemeServe did not answer in time.";
  if (kind === "bad-json") return "The answer is not JSON that Assist can read.";
  if (kind === "session-ended" || kind === "signed-out") return "The session ended.";
  if (kind === "read-only") return "This session cannot write on this environment.";
  if (kind === "dropped") return "";
  return `The call failed (${kind}).`;
}

function createFailure(result: Exclude<CreateResult, { ok: true }>): string {
  if (result.kind === "invalid") return `SchemeServe refused it: ${result.issues.map(({ name, message }) => (name ? `${name}: ${message}` : message)).join(" ")}`.trim();
  return failureText(result.kind, result.status);
}

function keyOf(identifier: unknown, insurerId: unknown): string {
  return JSON.stringify([identifier, insurerId]);
}

function idOf(item: Json): number {
  return item.endorsementLibId as number;
}

function compareFields(item: EndorsementToCreate, record: Json | undefined): ReadBackField[] {
  const intended: Record<EndorsementField, unknown> = { identifier: item.identifier, title: item.title, type: item.type, body: item.body, insurer: item.insurerId };
  const back: Record<EndorsementField, unknown> = record
    ? { identifier: record.identifier, title: record.title, type: record.type, body: record.body, insurer: record.insurerId }
    : { identifier: undefined, title: undefined, type: undefined, body: undefined, insurer: undefined };
  return ENDORSEMENT_FIELDS.map((field) => {
    const value = back[field];
    const same = record !== undefined && (field === "body" ? typeof value === "string" && normaliseHtml(value) === normaliseHtml(item.body) : value === intended[field]);
    return { field, intended: intended[field], readBack: value, same };
  });
}

// The step function of the load, and the report of its run for the panel.
export function endorsementLoadRun(input: EndorsementLoadRunInput): { step: StepFn; report: () => EndorsementLoadReport } {
  const { writes, reads, environment, schemeId, toCreate, onProgress } = input;
  const gap = input.writeGapMs ?? 0;
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const lastWrite = input.lastWrite ?? {};
  const report: EndorsementLoadReport = { created: [], notSent: [], readBack: [], others: [] };

  const write = async <T>(send: () => Promise<T>): Promise<T> => {
    if (lastWrite.at !== undefined) {
      const wait = lastWrite.at + gap - now();
      if (wait > 0) await sleep(wait);
    }
    try {
      return await send();
    } finally {
      lastWrite.at = now();
    }
  };

  const notSentFrom = (index: number): NotSentEndorsement[] => toCreate.slice(index).map(({ identifier, title, insurerId }) => ({ identifier, title, insurerId }));

  const run = async (): Promise<StepOutcome> => {
    const rows: ReadBackRow[] = [];
    const outcome = (state: StepOutcome["state"], reason?: string): StepOutcome => {
      const created = report.created.length > 0 ? ENDORSEMENT_STEP_TEXT.created(report.created.map(({ identifier, id }) => `${identifier} (id ${id})`)) : "";
      const notSent = report.notSent.length > 0 ? ENDORSEMENT_STEP_TEXT.notSent(report.notSent.map(({ identifier }) => identifier)) : "";
      const differs = rows.some(({ matches }) => !matches);
      const message = [reason, created, notSent].filter(Boolean).join(" ");
      return { state, ...(message ? { message } : {}), readBack: rows, ...(rows.length > 0 ? { check: differs ? ("differs" as const) : ("matches" as const) } : {}) };
    };
    // Nothing is sent: every endorsement is listed as not sent.
    const refuse = (reason: string, identifier?: string): StepOutcome => {
      report.failure = { ...(identifier ? { identifier } : {}), reason };
      report.notSent = notSentFrom(0);
      return outcome("failed", reason);
    };

    if (environment === "live") return refuse(ENDORSEMENT_STEP_TEXT.live);
    const allowed = new Set([0, ...input.insurerIds]);
    const keys = new Set<string>();
    for (const item of toCreate) {
      if (!allowed.has(item.insurerId)) return refuse(ENDORSEMENT_STEP_TEXT.badInsurer(item.identifier, item.insurerId), item.identifier);
      const key = keyOf(item.identifier, item.insurerId);
      if (keys.has(key)) return refuse(ENDORSEMENT_STEP_TEXT.twice(item.identifier), item.identifier);
      keys.add(key);
    }
    onProgress?.(0, toCreate.length);

    // 1. The read at Confirm.
    const first = await getEndorsementRecords(reads, schemeId);
    if (!first.ok) return refuse(ENDORSEMENT_STEP_TEXT.libraryUnreadable(failureText(first.kind, "status" in first ? first.status : undefined)));
    if (first.data.items.length !== first.data.reported) return refuse(ENDORSEMENT_STEP_TEXT.libraryIncomplete);
    const before = new Set(first.data.items.map(idOf));
    for (const item of toCreate) {
      const there = first.data.items.find((record) => keyOf(record.identifier, record.insurerId) === keyOf(item.identifier, item.insurerId));
      if (there) return refuse(ENDORSEMENT_STEP_TEXT.changed(item.identifier, idOf(there)), item.identifier);
    }

    // 3. The creates.
    const createdIds = new Set<number>();
    let stop: { state: StepOutcome["state"]; reason: string } | undefined;
    for (const [index, item] of toCreate.entries()) {
      const body: EndorsementCreateBody = { schemeId, insurerId: item.insurerId, identifier: item.identifier, title: item.title, type: item.type, body: item.body };
      const result = await write(() => createEndorsement(writes, body));
      if (result.ok) {
        createdIds.add(result.data.id);
        report.created.push({ identifier: item.identifier, title: item.title, insurerId: item.insurerId, id: result.data.id });
        onProgress?.(index + 1, toCreate.length);
        continue;
      }
      // A create that the client did not send leaves the current endorsement not sent too.
      report.notSent = notSentFrom(NOT_SENT_FAILURES.has(result.kind as ApiFailureKind) ? index : index + 1);
      if (result.kind === "invalid" || NOT_SENT_FAILURES.has(result.kind)) {
        const reason = result.kind === "invalid" ? ENDORSEMENT_STEP_TEXT.unconfirmed(item.identifier, createFailure(result)) : ENDORSEMENT_STEP_TEXT.notSentCreate(item.identifier, createFailure(result));
        stop = { state: "failed", reason };
        report.failure = { identifier: item.identifier, reason };
        break;
      }
      // 4. The create may have landed. Core does not keep identifiers unique, so read the library again.
      const unconfirmed = ENDORSEMENT_STEP_TEXT.unconfirmed(item.identifier, createFailure(result));
      const again = await getEndorsementRecords(reads, schemeId);
      let reason: string;
      if (!again.ok) reason = `${unconfirmed} ${ENDORSEMENT_STEP_TEXT.rereadFailed(item.identifier)}`;
      else if (again.data.items.length !== again.data.reported) reason = `${unconfirmed} ${ENDORSEMENT_STEP_TEXT.incomplete} ${ENDORSEMENT_STEP_TEXT.rereadFailed(item.identifier)}`;
      else {
        const added = again.data.items.filter((record) => keyOf(record.identifier, record.insurerId) === keyOf(item.identifier, item.insurerId) && !before.has(idOf(record)) && !createdIds.has(idOf(record)));
        if (added.length === 1) {
          const id = idOf(added[0]);
          createdIds.add(id);
          report.created.push({ identifier: item.identifier, title: item.title, insurerId: item.insurerId, id, unknownOutcome: true });
          reason = `${unconfirmed} ${ENDORSEMENT_STEP_TEXT.found(item.identifier, id)}`;
        } else reason = `${unconfirmed} ${added.length === 0 ? ENDORSEMENT_STEP_TEXT.noneFound(item.identifier) : ENDORSEMENT_STEP_TEXT.many(item.identifier, added.length)}`;
      }
      stop = { state: "outcome unknown", reason };
      report.failure = { identifier: item.identifier, reason };
      break;
    }

    if (report.created.length === 0) return outcome(stop?.state ?? "done", stop?.reason);

    // 5. The read-back.
    const back = await getEndorsementRecords(reads, schemeId);
    const backFailure = !back.ok ? failureText(back.kind, "status" in back ? back.status : undefined) : back.data.items.length !== back.data.reported ? ENDORSEMENT_STEP_TEXT.incomplete : undefined;
    if (!back.ok || backFailure !== undefined) {
      const reason = [stop?.reason, ENDORSEMENT_STEP_TEXT.readBackFailed(backFailure ?? "")].filter(Boolean).join(" ");
      return outcome(stop?.state === "failed" ? "failed" : "outcome unknown", reason);
    }
    const differ: string[] = [];
    const missing: string[] = [];
    for (const created of report.created) {
      const item = toCreate.find((entry) => entry.identifier === created.identifier && entry.insurerId === created.insurerId) as EndorsementToCreate;
      const record = back.data.items.find((entry) => idOf(entry) === created.id);
      const fields = compareFields(item, record);
      report.readBack.push({ identifier: created.identifier, id: created.id, found: record !== undefined, fields });
      for (const field of fields) rows.push({ field: `Endorsement ${created.identifier}: ${field.field}`, intended: field.intended, readBack: field.readBack, matches: field.same });
      if (!record) missing.push(ENDORSEMENT_STEP_TEXT.missing(created.identifier, created.id));
      else if (fields.some(({ same }) => !same)) differ.push(created.identifier);
      for (const other of back.data.items) {
        if (keyOf(other.identifier, other.insurerId) === keyOf(created.identifier, created.insurerId) && !createdIds.has(idOf(other))) {
          report.others.push(ENDORSEMENT_STEP_TEXT.other(created.identifier, idOf(other)));
        }
      }
    }
    const problems = [...missing, ...(differ.length > 0 ? [ENDORSEMENT_STEP_TEXT.differs(differ)] : []), ...report.others];
    const reason = [stop?.reason, ...problems].filter(Boolean).join(" ");
    if (stop) return outcome(stop.state, reason);
    return outcome(problems.length > 0 ? "failed" : "done", reason || undefined);
  };

  return { step: { operation: "create", run }, report: () => report };
}
