import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { QuestionSetVersion } from "../../client/schemes";
import { MIN_BATCH_BYTES } from "../../domain/bundle/batch";
import { HISTORIC_SIGNALS, type HistoricItem, type HistoricSignal } from "../../domain/bundle/historic";
import type { ExcludedItem } from "../../domain/bundle/scheme";
import type { BundleShape } from "../../domain/bundle/shape";
import type { BundleKind } from "../../domain/bundle/types";
import { EXPORT_KINDS, type ExportCut, type SchemeExport } from "./useExport";
import { EXPORT_RESULT_TEXT } from "./words";

// The choices of an export that change its result (slice 19 Task 5): the version, the kinds, the rating files, the picks, the
// cut, the batch limits, the shape, and the summary. It gives the state and each action of one export panel, so a UI needs no
// more than this hook and useExport.
//
// The two hooks have two lifetimes. useExport holds the reads and the cut. Call it once for the session, so that they stay when
// the panel closes. Call useExportChoices in the panel of one scheme, with the scheme id as its key. Its choices then go when
// the panel closes or the scheme changes.

const FIRST_KINDS: BundleKind[] = ["question-set", "ratings"];

const MEGABYTE = 1024 * 1024;

// The smallest size limit that a person can type, in megabytes. It rounds to 1049 bytes, not less than MIN_BATCH_BYTES, so
// an empty batch file never exceeds it.
export const SMALLEST_MEGABYTES = 0.001;

// A byte limit as megabytes, with up to three decimal places.
function megabytes(bytes: number): string {
  return String(Number((bytes / MEGABYTE).toFixed(3)));
}

// The limits that a person can type: a whole number of rules from 1, and a size from 0.001 MB.
function goodRules(text: string): boolean {
  return text.trim() !== "" && Number.isSafeInteger(Number(text)) && Number(text) >= 1;
}

function goodMegabytes(text: string): boolean {
  return text.trim() !== "" && Number.isFinite(Number(text)) && Number(text) >= SMALLEST_MEGABYTES;
}

function sameKinds(a: readonly BundleKind[], b: readonly BundleKind[]): boolean {
  return a.length === b.length && a.every((kind) => b.includes(kind));
}

export type ExportChoicesOptions = SchemeExport & {
  // The version of the open scheme. It is the first choice.
  version: QuestionSetVersion;
  // True while another run is in progress. Each action is then off, except the choice of the rating files, the
  // shape, and the summary.
  off: boolean;
};

export function useExportChoices({ version, state, off, onRead, onChoose, onDownload }: ExportChoicesOptions) {
  const [chosen, setChosen] = useState<QuestionSetVersion>(version);
  // Slice 12 Task 3: the export chooses the ratings by default, as part of the whole scheme.
  const [kinds, setKinds] = useState<BundleKind[]>(FIRST_KINDS);
  // The shape that the person picked. Until then, the recommended shape of the plan applies.
  const [shape, setShape] = useState<BundleShape | undefined>(undefined);
  const [summary, setSummary] = useState(true);
  // The limits as the person types them. They apply only on applyLimits.
  const [rulesText, setRulesText] = useState("");
  const [megabytesText, setMegabytesText] = useState("");
  // The count of refused tries since the last good limits. 0 means no problem.
  const [refusedLimits, setRefusedLimits] = useState(0);
  // Slice 10 Task 17: the text of each rating file that the person gave, in memory only, and the picked lookups.
  const [ratingFiles, setRatingFiles] = useState<string[]>([]);
  // Their names, in the same order, for the viewer.
  const [ratingNames, setRatingNames] = useState<readonly string[]>([]);
  // The places in ratingFiles of the files that the person edited in the file viewer.
  const [editedFiles, setEditedFiles] = useState<ReadonlySet<number>>(() => new Set());
  // The rating files of the last read. The same array as ratingFiles means that the read used them.
  const [readFiles, setReadFiles] = useState<string[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  // The count of file choices. Only the text of the last choice goes in ratingFiles.
  const ratingChoice = useRef(0);

  // A download in progress uses the plan, so the choices stay as they are until it ends.
  const making = state.status === "ready" ? state.making : undefined;
  const busy = off || state.status === "reading" || making !== undefined;
  // The plan shows only for the version and the kinds that it read.
  const ready = state.status === "ready" && state.plan.version === chosen && sameKinds(state.plan.kinds, kinds) ? state : undefined;
  const plan = ready?.plan;
  const building = ready?.building ?? false;
  const readOff = busy || kinds.length === 0;
  // The limits and the download need a complete plan.
  const limitsOff = plan === undefined || busy || building;
  // The button stays on while Assist makes the files, because a button that goes off loses the focus. A click then does nothing.
  const downloadOff = plan === undefined || off || building;
  const shown = plan && (shape ?? plan.recommended);

  // The fields show the limits of each new plan. A layout effect, so that no draw shows the old text as a typed limit.
  const planRules = plan?.limits.maxRules;
  const planBytes = plan?.limits.maxBytes;
  useLayoutEffect(() => {
    if (planRules === undefined || planBytes === undefined) return;
    setRulesText(String(planRules));
    setMegabytesText(megabytes(planBytes));
    setRefusedLimits(0);
  }, [planRules, planBytes]);

  // The picks of each new read. useExport gives the same array for each plan of one read, so a change of the cut or a
  // download does not reset the ticks.
  const planPicked = plan?.picked;
  useLayoutEffect(() => {
    if (planPicked !== undefined) setPicked(planPicked);
  }, [planPicked]);

  const typedLimits = planRules !== undefined && planBytes !== undefined && (rulesText !== String(planRules) || megabytesText !== megabytes(planBytes));
  const ownPicks = picked.length !== (planPicked?.length ?? 0) || picked.some((id) => !planPicked?.includes(id));

  const chooseVersion = (next: QuestionSetVersion) => {
    if (!busy) setChosen(next);
  };

  // A choice of Rules also chooses Endorsements and Lookups. Each can then be cleared.
  const holdKind = (kind: BundleKind, on: boolean) => {
    if (busy) return;
    const next = new Set(kinds);
    if (on) next.add(kind);
    else next.delete(kind);
    if (on && kind === "rules") {
      next.add("endorsements");
      next.add("lookups");
    }
    // The rating files go only with Lookups. A clear of Lookups drops them, and drops a file read in progress.
    if (!next.has("lookups")) {
      ratingChoice.current += 1;
      setRatingFiles([]);
      setEditedFiles(new Set());
    }
    setKinds(EXPORT_KINDS.filter((item) => next.has(item)));
  };

  // Read each rating file in the browser. A new choice of files replaces the earlier files. The text of an older choice
  // that comes after a newer choice is dropped.
  // It has no check of busy: the file picker of the browser can stay open while another run starts.
  const takeRatingFiles = (files: Iterable<File>) => {
    const choice = ++ratingChoice.current;
    const list = [...files];
    const keep = (texts: string[]) => {
      if (choice !== ratingChoice.current) return;
      setRatingFiles(texts);
      setEditedFiles(new Set());
      setRatingNames(list.map(({ name }) => name));
    };
    void Promise.all(list.map((file) => file.text())).then(keep, () => keep([]));
  };

  // The edited text of one rating file takes the place of the first text. The next read then checks it as a new file. It gives
  // false while a run uses the files.
  const editRatingFile = (index: number, text: string): boolean => {
    if (busy || ratingFiles[index] === undefined) return false;
    ratingChoice.current += 1;
    setRatingFiles(ratingFiles.map((old, at) => (at === index ? text : old)));
    setEditedFiles((old) => new Set(old).add(index));
    return true;
  };

  // Pick a lookup of the account for the next read.
  const holdPick = (id: number, on: boolean) => {
    if (!busy) setPicked((current) => (on ? [...current.filter((item) => item !== id), id] : current.filter((item) => item !== id)));
  };

  // The rating files and the picks go only with the Lookups kind.
  const read = () => {
    if (readOff) return;
    setReadFiles(ratingFiles);
    onRead(chosen, kinds, kinds.includes("lookups") ? { ratingFiles, picked } : { ratingFiles: [], picked: [] });
  };

  // Each change of the cut stays open while the plan builds. The choice shows at once, and the plan builds once the person
  // stops (useExport, CHOOSE_PAUSE_MS). The batch limits and the download wait for the build.
  const change = (part: Partial<ExportCut>) => {
    if (!plan || busy) return;
    onChoose({
      limits: plan.limits,
      riskGroups: plan.chosen,
      insurers: plan.chosenInsurers,
      excluded: plan.exclusions.filter((item) => item.excluded).map(({ kind, sourceId }) => ({ kind, sourceId })),
      historic: plan.historicCut,
      ...part,
    });
  };

  const holdRiskGroup = (riskGroup: string, on: boolean) => {
    if (plan) change({ riskGroups: plan.choices.map((choice) => choice.name).filter((item) => (item === riskGroup ? on : plan.chosen.includes(item))) });
  };

  // Set the whole list of insurers. An empty list means every insurer. Use this for more than one insurer: each action starts
  // from the plan of the last render, so the second of two actions in one event replaces the first. When every insurer is
  // already chosen, an empty list changes nothing, so the plan does not build again.
  const chooseInsurers = (ids: readonly number[]) => {
    if (!plan || (ids.length === 0 && plan.chosenInsurers.length === 0)) return;
    change({ insurers: plan.insurerChoices.map((choice) => choice.sourceId).filter((id): id is number => typeof id === "number" && ids.includes(id)) });
  };

  const holdInsurer = (insurerId: number, on: boolean) => {
    if (plan) chooseInsurers(on ? [...plan.chosenInsurers, insurerId] : plan.chosenInsurers.filter((id) => id !== insurerId));
  };

  // Leave out a whole historic group, or hold it.
  const leaveOutHistoric = (signal: HistoricSignal, leaveOut: boolean) => {
    if (!plan) return;
    const { leftOut, kept } = plan.historicCut;
    change({ historic: { leftOut: HISTORIC_SIGNALS.filter((item) => (item === signal ? leaveOut : leftOut.includes(item))), kept } });
  };

  // Put one item of a left-out group back, or leave it out again.
  const holdHistoricItem = (item: Pick<HistoricItem, "kind" | "sourceId">, hold: boolean) => {
    if (!plan) return;
    const { leftOut, kept } = plan.historicCut;
    const others = kept.filter((other) => other.kind !== item.kind || other.sourceId !== item.sourceId);
    change({ historic: { leftOut, kept: hold ? [...others, { kind: item.kind, sourceId: item.sourceId }] : others } });
  };

  // Hold a lookup, an endorsement, or a template, or exclude it.
  const changeItem = (item: ExcludedItem, hold: boolean) => {
    if (!plan) return;
    const excluded = plan.exclusions.filter((other) => (other.kind === item.kind && other.sourceId === item.sourceId ? !hold : other.excluded));
    change({ excluded: excluded.map(({ kind, sourceId }) => ({ kind, sourceId })) });
  };
  // The same function for each render, so that a tick draws again only the box that changed. It calls the function of the
  // last render.
  const lastChangeItem = useRef(changeItem);
  useEffect(() => {
    lastChangeItem.current = changeItem;
  });
  const holdItem = useCallback((item: ExcludedItem, hold: boolean) => lastChangeItem.current(item, hold), []);

  const typeRules = (text: string) => {
    if (!limitsOff) setRulesText(text);
  };
  const typeMegabytes = (text: string) => {
    if (!limitsOff) setMegabytesText(text);
  };

  // Apply the typed limits, or refuse them.
  const applyLimits = () => {
    if (!plan || limitsOff) return;
    if (!goodRules(rulesText) || !goodMegabytes(megabytesText)) {
      setRefusedLimits((count) => count + 1);
      return;
    }
    setRefusedLimits(0);
    change({ limits: { ...plan.limits, maxRules: Number(rulesText), maxBytes: Math.max(MIN_BATCH_BYTES, Math.round(Number(megabytesText) * MEGABYTE)) } });
  };

  const download = () => {
    if (downloadOff || making || !shown) return;
    onDownload(shown, summary);
  };

  const hasUnsent = chosen !== version || !sameKinds(kinds, FIRST_KINDS) || shape !== undefined || !summary || typedLimits || ratingFiles.length > 0 || ownPicks;

  return {
    // The read: idle, reading with its progress, failed with its reason, or ready.
    state,
    // The plan. Undefined until a read of the chosen version and kinds is complete.
    plan,
    // The files of the last download of this plan.
    done: ready?.done,
    // The batch in progress while Assist makes the files of a download.
    making,
    // busy: a read, a download, or another run is in progress. building: the plan builds again after a change of the cut.
    busy,
    building,
    readOff,
    limitsOff,
    downloadOff,
    version: chosen,
    kinds,
    ratingFileCount: ratingFiles.length,
    picked,
    // True when a choice of insurers changes what goes in the bundle.
    canCutInsurers: plan !== undefined && (["rules", "endorsements", "ratings"] as const).some((kind) => plan.kinds.includes(kind)) && plan.insurerChoices.length > 0,
    // True when the cut holds every insurer. chooseInsurers([]) chooses it, and a clear of the last insurer chooses it again.
    allInsurers: plan !== undefined && plan.chosenInsurers.length === 0,
    rulesText,
    megabytesText,
    // Why the typed limits did not apply.
    limitsProblem: refusedLimits > 0 ? EXPORT_RESULT_TEXT.badLimits : undefined,
    // The count of refused tries. A UI says the problem again when it changes.
    refusedLimits,
    // The fields with a bad value, after a refused try and until the person types a good value.
    badRules: refusedLimits > 0 && !goodRules(rulesText),
    badMegabytes: refusedLimits > 0 && !goodMegabytes(megabytesText),
    // True while the read has an input that the plan does not use: a rating file that the person gave after the read.
    readOpen: plan !== undefined && ratingFiles.length > 0 && ratingFiles !== readFiles,
    // True while the cut has a problem or an input that the plan does not use: a bad limit, a typed limit that is not
    // applied, or a change of the picked lookups that is not read. The download gives the plan without them.
    cutOpen: plan !== undefined && (refusedLimits > 0 || typedLimits || ownPicks),
    // The shape of the next download: the pick of the person, or the recommended shape. Undefined with no plan.
    shape: shown,
    summary,
    // True while this hook holds a choice that goes when the panel closes. The cut of the plan is in useExport.
    hasUnsent,
    chooseVersion,
    holdKind,
    takeRatingFiles,
    // The names and the texts of the rating files, for the viewer.
    ratingFiles: ratingFiles.map((text, index) => ({ name: ratingNames[index] ?? `rating-${index + 1}.csv`, text })),
    editRatingFile,
    // The count of the edited rating files. A UI asks before a click drops them.
    editedFileCount: editedFiles.size,
    holdPick,
    read,
    holdRiskGroup,
    holdInsurer,
    chooseInsurers,
    leaveOutHistoric,
    holdHistoricItem,
    holdItem,
    typeRules,
    typeMegabytes,
    applyLimits,
    chooseShape: (next: BundleShape) => setShape(next),
    chooseSummary: (on: boolean) => setSummary(on),
    download,
  };
}

export type ExportChoices = ReturnType<typeof useExportChoices>;
