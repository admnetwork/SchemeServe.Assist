import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { listDataLookups, readDataLookupColumns, readDataLookupSummary } from "../../client/data-lookups";
import { offeredLookups } from "../../domain/change/lookups";
import { listAccountInsurers } from "../../client/insurers";
import { pacedReads, ReadStoppedError } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import { fitImportChoices, forgetImportChoices, importChoicesStorageKey, loadImportChoices, saveImportChoices, type ChoiceStorage } from "../../domain/bundle/import-choices";
import { NO_EDITS, type ImportEdits } from "../../domain/bundle/import-plan";
import {
  buildMappings,
  bundleRecords,
  columnReadsNeeded,
  pendingColumnReads,
  reviewMappings,
  type Mapping,
  type MappingChoice,
  type MappingReview,
  type MappingTarget,
} from "../../domain/bundle/mapping";
import { typeTableOf } from "../../domain/bundle/type-table";
import type { Manifest } from "../../domain/bundle/types";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { failureReason } from "../text";

// The mapping review of an import, slice 7 Task 7. "Map to <env>" reads the insurers and the lookups of the target
// account, and the columns of each target lookup that has the name of a held or a reference-only lookup. Each read is a GET
// through the read queue (retry.ts). The review sends no write.
// The mappings and the person's choices hold ids and names only. They never go to the Worker.
// Slice 2a Task 13: the choices, and the edits of the proposal that the panel gives with keepEdits, stay in browser
// storage by environment and bundle id (import-choices.ts). A map of the same bundle takes them back, without each one
// that no longer fits. clear drops the review and keeps the stored choices. forget drops both: the import closed.
// forgetKept removes the stored choices only: the import completed, and the review stays on show.
// earlierLeftOut gives the units that the person left out in an earlier session, so that the proposal can say so. A unit
// that the person leaves out in this session is not in it, also after a second map of the same bundle.

export type MappingRead =
  | { status: "idle" }
  | { status: "reading" }
  | { status: "failed"; reason: string }
  | { status: "ready"; mappings: Mapping[]; target: MappingTarget; sources: Source[]; notRead: string[] };

type MappingOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Browser storage for the kept choices. Without it, the choices stay in React state only.
  storage?: ChoiceStorage | null;
};

// The bundle and the environment of the review whose choices go to storage.
type KeptScope = { bundleId: string; environment: EnvironmentName };

export const MAPPING_TEXT = {
  sessionEnded: "The session ended before Assist read the target. Assist mapped nothing.",
  unexpected: "Assist stopped because of an unexpected error. Assist mapped nothing.",
} as const;

function ended(kind: ApiFailureKind | "incomplete" | "stopped" | "bad-id"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

type Outcome = MappingRead | { status: "session-ended" } | { status: "dropped" };

export function useMapping({ session, fetch, onSessionEnded, storage = null }: MappingOptions) {
  const sessionApi = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const queue = useMemo(() => pacedReads(sessionApi), [sessionApi]);
  const [read, setRead] = useState<MappingRead>({ status: "idle" });
  const [choices, setChoices] = useState<ReadonlyMap<string, MappingChoice>>(new Map());
  // The edits of the proposal that the panel keeps. Undefined until a map takes kept edits back or the panel keeps one.
  const [keptEdits, setKeptEdits] = useState<ImportEdits | undefined>(undefined);
  const [earlierLeftOut, setEarlierLeftOut] = useState<readonly string[]>([]);
  // The units that the person left out in this session, by the storage key of the bundle and the environment.
  const ownLeftOut = useRef(new Map<string, Set<string>>());
  const [scope, setScope] = useState<KeptScope | undefined>(undefined);
  const latest = useRef(0);
  // The column reads in progress, by map and lookup id.
  const reading = useRef(new Set<string>());
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  const run = useCallback(
    async (manifest: Manifest, files: { get(name: string): Uint8Array | undefined }, environment: EnvironmentName, isCurrent: () => boolean): Promise<Outcome> => {
      const api = queue.reads({ isCurrent });
      const insurers = await listAccountInsurers(api, isCurrent);
      if (!insurers.ok) {
        if (insurers.kind === "stopped") return { status: "dropped" };
        if (ended(insurers.kind)) return { status: "session-ended" };
        const base = `Assist could not read the insurers of ${environment}.`;
        const reason = insurers.kind === "incomplete" ? `${base} SchemeServe sent the list in parts that do not agree.` : failureReason(base, insurers.kind, "status" in insurers ? insurers.status : undefined);
        return { status: "failed", reason };
      }
      const insurersAt = new Date().toISOString();
      if (!isCurrent()) return { status: "dropped" };
      const lookups = await listDataLookups(api, isCurrent);
      if (!lookups.ok) {
        if (lookups.kind === "stopped") return { status: "dropped" };
        if (ended(lookups.kind)) return { status: "session-ended" };
        const base = `Assist could not read the lookups of ${environment}.`;
        const reason = lookups.kind === "incomplete" ? `${base} SchemeServe sent the list in parts that do not agree.` : failureReason(base, lookups.kind, "status" in lookups ? lookups.status : undefined);
        return { status: "failed", reason };
      }
      const lookupsAt = new Date().toISOString();
      const targetInsurers = insurers.data.map(({ insurerId, name }) => ({ id: insurerId, name }));
      const targetLookups = offeredLookups(lookups.data).map(({ dataLookupId, displayName }) => ({ id: dataLookupId, name: displayName }));
      // The columns of each target lookup that has the name of a held or a reference-only lookup. A failed read leaves
      // that mapping open, and the review goes on.
      const lookupColumns = new Map<number, readonly unknown[] | "unread">();
      const lookupRows = new Map<number, number>();
      const records = bundleRecords(files, manifest);
      for (const id of columnReadsNeeded(manifest, targetLookups, records)) {
        if (!isCurrent()) return { status: "dropped" };
        // One GET of one row. It gives the columns and the row count.
        const lookup = await readDataLookupSummary(api, id);
        if (!lookup.ok && ended(lookup.kind)) return { status: "session-ended" };
        lookupColumns.set(id, lookup.ok ? lookup.data.columns : "unread");
        if (lookup.ok) lookupRows.set(id, lookup.data.rowCount);
      }
      if (!isCurrent()) return { status: "dropped" };
      const types = typeTableOf(environment);
      const target: MappingTarget = { environment, insurers: targetInsurers, lookups: targetLookups, lookupColumns, lookupRows, types };
      const mappings = buildMappings(manifest, records, target);
      const sources: Source[] = [
        { id: "map-insurers", name: "Insurers of the account", environment, path: "/insurers/", readAt: insurersAt, size: { insurers: targetInsurers.length } },
        { id: "map-lookups", name: "Lookups of the account", environment, path: "/datalookups/", readAt: lookupsAt, size: { lookups: targetLookups.length }, note: "Names only." },
      ];
      if (lookupColumns.size > 0) {
        // Each lookup by id and name, so that the card lists them and opens the rows of each (slice 7 Task 19).
        const names = new Map(targetLookups.map(({ id, name }) => [id, name]));
        const records = [...lookupColumns.keys()].map((id) => ({ id, name: names.get(id) ?? "" }));
        sources.push({ id: "map-columns", name: "Columns of lookups", environment, path: "/datalookups/{id}?Size=1", readAt: lookupsAt, size: { lookups: lookupColumns.size }, records });
      }
      if (types) {
        const conditions = types.filter(({ kind }) => kind === "condition-type").length;
        sources.push({
          id: "map-types",
          name: "Condition and action types",
          environment,
          path: "committed table",
          readAt: lookupsAt,
          size: { "condition types": conditions, "action types": types.length - conditions },
          note: "From Nic's query of 2026-11-25. Core has no route that lists them.",
        });
      }
      const notRead = [
        `Categories of ${environment}: Core has no route that lists the categories.`,
        `Document templates of ${environment}: Assist does not read them. The import creates each template that the bundle holds on the new scheme.`,
        ...(types ? [] : [`Condition and action types of ${environment}: Assist does not know the type table of ${environment} yet.`]),
      ];
      return { status: "ready", mappings, target, sources, notRead };
    },
    [queue],
  );

  // Read the target and map the bundle. A new map drops the choices of an earlier map.
  const map = useCallback(
    async (manifest: Manifest, files: { get(name: string): Uint8Array | undefined }, environment: EnvironmentName): Promise<MappingRead | undefined> => {
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity;
      setChoices(new Map());
      setKeptEdits(undefined);
      setEarlierLeftOut([]);
      setScope(undefined);
      // A column read of an earlier map no longer counts.
      reading.current.clear();
      setRead({ status: "reading" });
      let outcome: Outcome;
      try {
        outcome = await run(manifest, files, environment, current);
      } catch (error) {
        if (error instanceof StaleSessionError || error instanceof ReadStoppedError) outcome = { status: "dropped" };
        else {
          console.error("Assist mapping review:", error);
          outcome = { status: "failed", reason: MAPPING_TEXT.unexpected };
        }
      }
      if (!mounted.current) return undefined;
      if (outcome.status === "session-ended") {
        setRead({ status: "failed", reason: MAPPING_TEXT.sessionEnded });
        endedRef.current();
        return undefined;
      }
      if (outcome.status === "dropped" || !current()) return undefined;
      if (outcome.status === "ready") {
        const stored = loadImportChoices(storage, manifest.bundleId, environment);
        if (stored) {
          const fitted = fitImportChoices(stored, outcome.mappings, outcome.target);
          setChoices(fitted.choices);
          setKeptEdits(fitted.edits);
          const own = ownLeftOut.current.get(importChoicesStorageKey(manifest.bundleId, environment));
          setEarlierLeftOut(fitted.edits.leftOutUnits.filter((key) => !own?.has(key)));
        }
        setScope({ bundleId: manifest.bundleId, environment });
      }
      setRead(outcome);
      return outcome;
    },
    [session, run, storage],
  );

  // Set or clear the choice of one mapping.
  const choose = useCallback((key: string, choice: MappingChoice | undefined) => {
    setChoices((previous) => {
      const next = new Map(previous);
      if (choice) next.set(key, choice);
      else next.delete(key);
      return next;
    });
  }, []);

  // Keep the edits of the proposal with the choices.
  const keepEdits = useCallback(
    (edits: ImportEdits) => {
      setKeptEdits(edits);
      // A unit that the person put back is no longer a choice of an earlier session.
      setEarlierLeftOut((previous) => previous.filter((key) => edits.leftOutUnits.includes(key)));
      if (!scope) return;
      const storageKey = importChoicesStorageKey(scope.bundleId, scope.environment);
      const own = ownLeftOut.current.get(storageKey) ?? new Set<string>();
      for (const key of edits.leftOutUnits) if (!earlierLeftOut.includes(key)) own.add(key);
      ownLeftOut.current.set(storageKey, own);
    },
    [scope, earlierLeftOut],
  );

  // Drop the review and any read in progress. The stored choices stay.
  const clear = useCallback(() => {
    latest.current += 1;
    setRead((previous) => (previous.status === "idle" ? previous : { status: "idle" }));
    setChoices(new Map());
    setKeptEdits(undefined);
    setEarlierLeftOut([]);
    setScope(undefined);
  }, []);

  // Remove the stored choices of the review. No later choice of this review goes to storage.
  const forgetKept = useCallback(() => {
    if (scope) forgetImportChoices(storage, scope.bundleId, scope.environment);
    setScope(undefined);
  }, [scope, storage]);

  // True when browser storage has the choices now. A full or a blocked storage does not have them.
  const isKept = useCallback(() => scope !== undefined && loadImportChoices(storage, scope.bundleId, scope.environment) !== undefined, [scope, storage]);

  // The import closed: drop the review and the stored choices.
  const forget = useCallback(() => {
    forgetKept();
    clear();
  }, [forgetKept, clear]);

  // Each change of the choices or the edits of the review goes to storage at once.
  useEffect(() => {
    if (!scope) return;
    saveImportChoices(storage, scope.bundleId, scope.environment, { choices, edits: keptEdits ?? NO_EDITS });
  }, [scope, storage, choices, keptEdits]);

  const review: MappingReview | undefined = useMemo(() => (read.status === "ready" ? reviewMappings(read.mappings, choices, read.target) : undefined), [read, choices]);

  const setColumns = useCallback((id: number, columns: readonly unknown[] | "unread") => {
    setRead((previous) => {
      if (previous.status !== "ready") return previous;
      const lookupColumns = new Map(previous.target.lookupColumns);
      lookupColumns.set(id, columns);
      return { ...previous, target: { ...previous.target, lookupColumns } };
    });
  }, []);

  // The columns of a lookup that the person picked for a held or a reference-only lookup: one GET of one row through
  // the same queue. A failed read marks the lookup "unread", and the mapping is not resolved.
  useEffect(() => {
    if (!review || read.status !== "ready") return;
    const request = latest.current;
    const identity = session.identity;
    const current = () => mounted.current && request === latest.current && session.current() === identity;
    for (const id of pendingColumnReads(review)) {
      // Keyed by the map, so that an open read of an earlier map does not hold back this one.
      const key = `${request}:${id}`;
      if (reading.current.has(key)) continue;
      reading.current.add(key);
      const api = queue.reads({ isCurrent: current });
      void readDataLookupColumns(api, id)
        .then((columns) => {
          if (!current()) return;
          if (!columns.ok && ended(columns.kind)) {
            setRead({ status: "failed", reason: MAPPING_TEXT.sessionEnded });
            endedRef.current();
            return;
          }
          setColumns(id, columns.ok ? columns.data : "unread");
        })
        .catch((error: unknown) => {
          // The read queue stops with ReadStoppedError when the review is no longer current. Any other error marks the
          // lookup unread, so that the mapping does not stay on "reading".
          if (error instanceof ReadStoppedError || error instanceof StaleSessionError || !current()) return;
          console.error("Assist mapping review:", error);
          setColumns(id, "unread");
        })
        .finally(() => reading.current.delete(key));
    }
  }, [review, read.status, session, queue, setColumns]);

  return { read, review, choices, keptEdits, earlierLeftOut, map, choose, keepEdits, clear, forget, forgetKept, isKept };
}

export type Mapper = ReturnType<typeof useMapping>;
