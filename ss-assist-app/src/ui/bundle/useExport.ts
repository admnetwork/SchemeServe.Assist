import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { listSchemeInsurerRecords, type InsurerRecord } from "../../client/insurers";
import { getQuestionSet, getScheme, isId, type QuestionSetVersion } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { buildQuestionSetBundle } from "../../domain/bundle/question-set";
import type { BundleInsurer, BundleProblem } from "../../domain/bundle/types";
import { zipBundle } from "../../domain/bundle/zip";
import type { Source } from "../../domain/proposal";
import { failureReason } from "../text";
import { downloadFile } from "./download";

// Export a whole question set as one zip. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 2.
// Load: read the scheme, the chosen version of the question set, and the insurers of the scheme. Each call is a GET
// with the session of the browser, so export works on every environment, also live.
// Act: code builds the bundle and the zip. Apply: no write. The browser downloads the zip.
// The bundle never goes to the Worker or to browser storage. It stays in memory until the download starts.

export const EXPORT_TEXT = {
  schemeUnreadable: "Assist could not read the scheme from SchemeServe.",
  setUnreadable: "Assist could not read the question set from SchemeServe.",
  insurersUnreadable: "Assist could not read the insurers of the scheme from SchemeServe.",
  insurersIncomplete: "Assist could not read the insurers of the scheme from SchemeServe. SchemeServe sent the list of insurers in parts that do not agree.",
  setShape: "SchemeServe sent the question set in a form that Assist does not expect. Assist made no file.",
  noRiskGroups:
    "SchemeServe sent no risk groups. SchemeServe sends them only to a master user of the account that owns the scheme. Assist made no file.",
  problems: "Assist found a problem in the bundle and made no file.",
  unexpected: "Assist stopped because of an unexpected error. Assist made no file.",
  sessionEnded: "The session ended before the export was complete. Assist made no file.",
} as const;

export type ExportDone = {
  file: string;
  batches: number;
  units: number;
  unmoved: number;
  sources: Source[];
};

export type ExportState =
  | { status: "idle" }
  | { status: "reading" }
  // The reason is fixed text, with the status of a failed read. debug holds problem kinds only, never values.
  | { status: "failed"; reason: string; debug?: string }
  | ({ status: "exported" } & ExportDone);

type ExportOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives the file to the person. Tests give a double.
  download?: (name: string, bytes: Uint8Array) => void;
};

function ended(kind: ApiFailureKind | "incomplete" | "stopped"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

function toBundleInsurer({ insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration }: InsurerRecord): BundleInsurer {
  return { sourceId: insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

// The name of the zip: the environment, the scheme id, and the version. No scheme name, so the name needs no escape.
export function zipName(environment: string, schemeId: number, version: QuestionSetVersion): string {
  return `assist-bundle-${environment}-scheme-${schemeId}-${version}.zip`;
}

function problemKinds(problems: readonly BundleProblem[]): string {
  return [...new Set(problems.map((problem) => problem.kind))].join(", ");
}

type Outcome = { kind: "done"; done: ExportDone } | { kind: "failed"; reason: string; debug?: string } | { kind: "session-ended" } | { kind: "dropped" };

export function useExport({ session, fetch, onSessionEnded, download = downloadFile }: ExportOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [state, setState] = useState<ExportState>({ status: "idle" });
  // The scheme of the last export. A new scheme shows the panel idle again.
  const [schemeId, setSchemeId] = useState<number | undefined>(undefined);
  const latest = useRef(0);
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
    async (id: number, version: QuestionSetVersion, isCurrent: () => boolean): Promise<Outcome> => {
      const identity = session.identity;
      const readAt = new Date().toISOString();
      const scheme = await getScheme(api, id);
      if (!scheme.ok) {
        if (ended(scheme.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.schemeUnreadable, scheme.kind, scheme.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };
      const set = await getQuestionSet(api, id, version);
      if (!set.ok) {
        if (ended(set.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.setUnreadable, set.kind, set.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };
      const insurers = await listSchemeInsurerRecords(api, id, isCurrent);
      if (!insurers.ok) {
        if (insurers.kind === "stopped") return { kind: "dropped" };
        if (insurers.kind === "incomplete") return { kind: "failed", reason: EXPORT_TEXT.insurersIncomplete };
        if (ended(insurers.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.insurersUnreadable, insurers.kind, insurers.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };

      const record = scheme.data;
      const schemeName = typeof record.name === "string" ? record.name : "";
      // Core has no route that gives the name of a category, so the name is empty. Import asks for a category.
      const primaryCategory = { sourceId: isId(record.primaryCategoryId) ? record.primaryCategoryId : 0, name: "" };
      const built = await buildQuestionSetBundle({
        bundleId: crypto.randomUUID(),
        source: { environment: identity.environment, schemeId: id, schemeName, questionSetVersion: version, readAt },
        scheme: { primaryCategory, insurers: insurers.data.map(toBundleInsurer) },
        set: set.data,
      });
      if (!built.ok) {
        if (built.reason === "set-unreadable") return { kind: "failed", reason: EXPORT_TEXT.setShape };
        if (built.reason === "no-risk-groups") return { kind: "failed", reason: EXPORT_TEXT.noRiskGroups };
        return { kind: "failed", reason: EXPORT_TEXT.problems, debug: problemKinds(built.problems) };
      }
      if (!isCurrent()) return { kind: "dropped" };

      const file = zipName(identity.environment, id, version);
      download(file, zipBundle(built.files));
      const { manifest } = built;
      const sources: Source[] = [
        { id: "export-scheme", name: "Scheme", environment: identity.environment, path: `/schemes/${id}`, readAt, size: {} },
        {
          id: "export-question-set",
          name: `Question set, ${version}`,
          environment: identity.environment,
          path: `/questionsets/scheme/${id}/${version}`,
          readAt,
          size: { units: manifest.units.length },
        },
        {
          id: "export-insurers",
          name: "Insurers of the scheme",
          environment: identity.environment,
          path: `/insurers?schemes=${id}`,
          readAt,
          size: { insurers: insurers.data.length },
        },
      ];
      return {
        kind: "done",
        done: { file, batches: manifest.batches.length, units: manifest.units.length, unmoved: manifest.unmoved.length, sources },
      };
    },
    [api, session, download],
  );

  const start = useCallback(
    async (id: number, version: QuestionSetVersion) => {
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity;
      setSchemeId(id);
      setState({ status: "reading" });
      let outcome: Outcome;
      try {
        outcome = await run(id, version, current);
      } catch (error) {
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", reason: EXPORT_TEXT.unexpected };
      }
      if (!mounted.current) return;
      if (outcome.kind === "session-ended") {
        // A final state, so the panel does not stay on "reading" if it shows again.
        setState({ status: "failed", reason: EXPORT_TEXT.sessionEnded });
        endedRef.current();
        return;
      }
      if (outcome.kind === "dropped" || !current()) return;
      if (outcome.kind === "failed") setState({ status: "failed", reason: outcome.reason, debug: outcome.debug });
      else setState({ status: "exported", ...outcome.done });
    },
    [session, run],
  );

  // A new scheme shows the panel idle. The state of another scheme does not show.
  const stateFor = useCallback((id: number): ExportState => (id === schemeId ? state : { status: "idle" }), [schemeId, state]);

  return { stateFor, start };
}

export type Exporter = ReturnType<typeof useExport>;
