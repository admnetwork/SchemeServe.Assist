import { useMemo, useRef, useState } from "react";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { compareBundles, type CompareSide } from "../../domain/bundle/compare";
import { lostLinksOf, readComparedBundle, type ComparedBundle, type ComparedRead } from "../../domain/bundle/compare-read";
import { questionSetRecords } from "../../domain/bundle/question-set";
import type { BuiltFileKind, BuiltOrigin, Unmoved } from "../../domain/bundle/types";
import type { QuestionSet } from "../../domain/question-set/types";

// The compare of a finished scheme with the current build, or with the export of the new scheme (slice 11 Task 17). It reads files and the
// build in memory. It makes no request, and it never changes the build.

export type CurrentBuild = { set: QuestionSet; file: string; fileKind: BuiltFileKind; state: string };

const day = (time: string) => new Date(time).toLocaleDateString("en-GB");

// One side with the words that name it.
// - bundleId: absent for the current build, because a build gets its id at the hand-over.
// - lost: the triggers and validators with no target. The records can hold them, but the counts do not include them.
export type ComparedSide = CompareSide & { about: string; bundleId?: string; origin?: BuiltOrigin; riskGroupCut: readonly string[]; unmoved: readonly Unmoved[]; lost: readonly Unmoved[] };

export type CompareLoad = { status: "none" } | { status: "reading" } | { status: "failed"; read: Exclude<ComparedRead, { ok: true }> } | { status: "loaded"; side: ComparedSide };

function aboutBundle({ source, origin }: ComparedBundle): string {
  if (origin) return `"${origin.schemeName}", a bundle that Assist built from "${origin.file}" on ${day(origin.builtAt)}. It is not an export of a scheme.`;
  return aboutExport(source);
}

function aboutExport({ schemeName, schemeId, environment, questionSetVersion, readAt }: Pick<NonNullable<ComparedBundle["source"]>, "schemeName" | "schemeId" | "environment" | "questionSetVersion" | "readAt">): string {
  return `"${schemeName}" from ${environment}. Scheme id ${String(schemeId)}, ${questionSetVersion} question set, exported ${day(readAt)}.`;
}

function bundleSide(bundle: ComparedBundle): ComparedSide {
  const { records, bundleId, origin, riskGroupCut, unmoved } = bundle;
  return { records, bundleId, origin, riskGroupCut, unmoved, about: aboutBundle(bundle), lost: lostLinksOf(records) };
}

export function referenceSide({ set, source, exported, unmoved }: LoadedReference): ComparedSide {
  const { records } = questionSetRecords(set);
  return { records, bundleId: source.bundleId, about: aboutExport({ ...source, ...exported }), riskGroupCut: [], unmoved, lost: lostLinksOf(records) };
}

function currentSide(set: QuestionSet): ComparedSide {
  const { records, unmoved } = questionSetRecords(set);
  return { records, unmoved, about: "", riskGroupCut: [], lost: lostLinksOf(records) };
}

// The load of one side. A newer load replaces an older one that is still in progress.
function useLoad() {
  const [load, setLoad] = useState<CompareLoad>({ status: "none" });
  const token = useRef(0);
  const set = (next: CompareLoad) => {
    token.current++;
    setLoad(next);
  };
  async function take(files: File[]) {
    set({ status: "reading" });
    const mine = token.current;
    const read = await readComparedBundle(files);
    if (mine !== token.current) return;
    setLoad(read.ok ? { status: "loaded", side: bundleSide(read.bundle) } : { status: "failed", read });
  }
  return { load, set, take };
}

// finished is the load of the finished scheme, and other is the load of the export of the new scheme. isCurrent: the built side is the current build.
export function useCompare(build: CurrentBuild | undefined) {
  const finished = useLoad();
  const other = useLoad();
  const from = finished.load.status === "loaded" ? finished.load.side : undefined;
  const isCurrent = other.load.status === "none";
  const set = isCurrent && from !== undefined ? build?.set : undefined;
  const current = useMemo((): ComparedSide | undefined => (set === undefined ? undefined : currentSide(set)), [set]);
  const to = other.load.status === "loaded" ? other.load.side : current;
  const compare = useMemo(() => (from === undefined || to === undefined ? undefined : compareBundles(from, to)), [from, to]);
  return { finished, other, isCurrent, from, to, compare };
}
