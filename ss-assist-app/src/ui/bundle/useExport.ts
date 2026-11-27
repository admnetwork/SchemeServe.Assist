import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { listSchemeInsurerRecords, type InsurerRecord } from "../../client/insurers";
import { getQuestionSet, getScheme, isId, type QuestionSetVersion } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { riskGroupChoices } from "../../domain/bundle/cut";
import { buildQuestionSetBundle, type QuestionSetBundleInput, type QuestionSetBundleResult } from "../../domain/bundle/question-set";
import { bundleBytes, recommendShape, shapeDownloads, type BundleShape } from "../../domain/bundle/shape";
import { bundleSummary } from "../../domain/bundle/summary";
import type { BundleProblem, CutItem, BundleInsurer } from "../../domain/bundle/types";
import type { Source } from "../../domain/proposal";
import { failureReason } from "../text";
import { downloadFile } from "./download";

// Export a question set, whole or cut by risk group, in the shape that the person picks.
// Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 2 and 3.
// Load: read the scheme, the chosen version of the question set, and the insurers of the scheme. Each call is a GET
// with the session of the browser, so export works on every environment, also live.
// Act: code builds the bundle for the cut, and gives the plan with the recommended shape. A change of the cut builds
// the bundle again from the same reads. Apply: no write. The browser downloads the files of the chosen shape.
// The reads and the bundle never go to the Worker or to browser storage. They stay in memory in this hook.

export const EXPORT_TEXT = {
  schemeUnreadable: "Assist could not read the scheme from SchemeServe.",
  setUnreadable: "Assist could not read the question set from SchemeServe.",
  insurersUnreadable: "Assist could not read the insurers of the scheme from SchemeServe.",
  insurersIncomplete: "Assist could not read the insurers of the scheme from SchemeServe. SchemeServe sent the list of insurers in parts that do not agree.",
  setShape: "SchemeServe sent the question set in a form that Assist does not expect. Assist made no file.",
  noRiskGroups:
    "SchemeServe sent no risk groups. SchemeServe sends them only to a master user of the account that owns the scheme. Assist made no file.",
  problems: "Assist found a problem in the bundle and made no file.",
  unknownRiskGroup: "The question set has no risk group with a chosen name. Read the question set again. Assist made no file.",
  unexpected: "Assist stopped because of an unexpected error. Assist made no file.",
  sessionEnded: "The session ended before the export was complete. Assist made no file.",
} as const;

// The plan of the export: the cut, the counts, the total size, and the recommended shape.
export type ExportPlan = {
  version: QuestionSetVersion;
  // The risk groups that the person can choose. Main is not one of them, because Main always goes.
  choices: CutItem[];
  // The names of the chosen risk groups. None means the whole set.
  chosen: string[];
  units: number;
  batches: number;
  bytes: number;
  unmoved: number;
  recommended: BundleShape;
  sources: Source[];
};

// The files that the last download gave.
export type ExportDone = { shape: BundleShape; files: string[]; summary: boolean };

export type ExportState =
  | { status: "idle" }
  | { status: "reading" }
  // The reason is fixed text, with the status of a failed read. debug holds problem kinds only, never values.
  | { status: "failed"; reason: string; debug?: string }
  // building is true while a change of the cut builds the bundle again.
  | { status: "ready"; plan: ExportPlan; building: boolean; done?: ExportDone };

type ExportOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives a file to the person. Tests give a double.
  download?: (name: string, bytes: Uint8Array, type: string) => void;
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

// The reads of the last export, held in memory only. A change of the cut builds the bundle again from them.
type ExportRead = {
  id: number;
  version: QuestionSetVersion;
  environment: string;
  input: Omit<QuestionSetBundleInput, "bundleId" | "riskGroups">;
  sources: Source[];
  built: Extract<QuestionSetBundleResult, { ok: true }>;
};

type Built = { kind: "built"; built: Extract<QuestionSetBundleResult, { ok: true }> } | { kind: "failed"; reason: string; debug?: string };

type Outcome =
  | { kind: "done"; read: ExportRead }
  | { kind: "failed"; reason: string; debug?: string }
  | { kind: "session-ended" }
  | { kind: "dropped" };

async function build(input: ExportRead["input"], chosen: readonly string[]): Promise<Built> {
  const built = await buildQuestionSetBundle({ ...input, bundleId: crypto.randomUUID(), riskGroups: chosen });
  if (built.ok) return { kind: "built", built };
  if (built.reason === "set-unreadable") return { kind: "failed", reason: EXPORT_TEXT.setShape };
  if (built.reason === "no-risk-groups") return { kind: "failed", reason: EXPORT_TEXT.noRiskGroups };
  if (built.reason === "unknown-risk-group") return { kind: "failed", reason: EXPORT_TEXT.unknownRiskGroup };
  return { kind: "failed", reason: EXPORT_TEXT.problems, debug: problemKinds(built.problems) };
}

function planOf(read: ExportRead, chosen: readonly string[]): ExportPlan {
  const { manifest, files } = read.built;
  const bytes = bundleBytes(files);
  return {
    version: read.version,
    choices: riskGroupChoices(read.input.set),
    chosen: [...chosen],
    units: manifest.units.length,
    batches: manifest.batches.length,
    bytes,
    unmoved: manifest.unmoved.length,
    recommended: recommendShape(bytes),
    sources: read.sources,
  };
}

export function useExport({ session, fetch, onSessionEnded, download = downloadFile }: ExportOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const [state, setState] = useState<ExportState>({ status: "idle" });
  // The scheme of the last export. A new scheme shows the panel idle again.
  const [schemeId, setSchemeId] = useState<number | undefined>(undefined);
  const lastRead = useRef<ExportRead | undefined>(undefined);
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
      lastRead.current = undefined;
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
      const input: ExportRead["input"] = {
        source: { environment: identity.environment, schemeId: id, schemeName, questionSetVersion: version, readAt },
        scheme: { primaryCategory, insurers: insurers.data.map(toBundleInsurer) },
        set: set.data,
      };
      const built = await build(input, []);
      if (built.kind === "failed") return built;
      if (!isCurrent()) return { kind: "dropped" };

      const sources: Source[] = [
        { id: "export-scheme", name: "Scheme", environment: identity.environment, path: `/schemes/${id}`, readAt, size: {} },
        {
          id: "export-question-set",
          name: `Question set, ${version}`,
          environment: identity.environment,
          path: `/questionsets/scheme/${id}/${version}`,
          readAt,
          size: { units: built.built.manifest.units.length },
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
      return { kind: "done", read: { id, version, environment: identity.environment, input, sources, built: built.built } };
    },
    [api, session],
  );

  // Read the chosen version and build the plan of the whole set.
  const read = useCallback(
    async (id: number, version: QuestionSetVersion) => {
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity;
      setSchemeId(id);
      lastRead.current = undefined;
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
      if (outcome.kind === "failed") {
        setState({ status: "failed", reason: outcome.reason, debug: outcome.debug });
        return;
      }
      lastRead.current = outcome.read;
      setState({ status: "ready", plan: planOf(outcome.read, []), building: false });
    },
    [session, run],
  );

  // Build the bundle again for the chosen risk groups, from the same reads. No new read.
  const choose = useCallback(
    async (id: number, chosen: readonly string[]) => {
      const last = lastRead.current;
      if (!last || last.id !== id) return;
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity && lastRead.current === last;
      // The plan keeps its counts until the new build is complete. The choice shows at once.
      setState((previous) => (previous.status === "ready" ? { status: "ready", plan: { ...previous.plan, chosen: [...chosen] }, building: true } : previous));
      let built: Built;
      try {
        built = await build(last.input, chosen);
      } catch {
        built = { kind: "failed", reason: EXPORT_TEXT.unexpected };
      }
      if (!current()) return;
      if (built.kind === "failed") {
        lastRead.current = undefined;
        setState({ status: "failed", reason: built.reason, debug: built.debug });
        return;
      }
      last.built = built.built;
      setState({ status: "ready", plan: planOf(last, chosen), building: false });
    },
    [session],
  );

  // Give the files of the plan in the chosen shape. It reads nothing and builds nothing new, apart from the zip and
  // summary.md.
  const downloadPlan = useCallback(
    (id: number, shape: BundleShape, summary: boolean) => {
      const last = lastRead.current;
      if (!last || last.id !== id || state.status !== "ready" || state.building) return;
      const { manifest, files } = last.built;
      const chosen = manifest.cut.riskGroups.map(({ name }) => name);
      let downloads;
      try {
        downloads = shapeDownloads(files, {
          shape,
          zipName: zipName(last.environment, id, last.version),
          ...(summary ? { summary: bundleSummary(manifest) } : {}),
        });
        for (const item of downloads) download(item.name, item.bytes, item.type);
      } catch {
        setState({ status: "failed", reason: EXPORT_TEXT.unexpected });
        lastRead.current = undefined;
        return;
      }
      setState({ status: "ready", plan: planOf(last, chosen), building: false, done: { shape, files: downloads.map(({ name }) => name), summary } });
    },
    [state, download],
  );

  // A new scheme shows the panel idle. The state of another scheme does not show.
  const stateFor = useCallback((id: number): ExportState => (id === schemeId ? state : { status: "idle" }), [schemeId, state]);

  return { stateFor, read, choose, download: downloadPlan };
}

export type Exporter = ReturnType<typeof useExport>;
