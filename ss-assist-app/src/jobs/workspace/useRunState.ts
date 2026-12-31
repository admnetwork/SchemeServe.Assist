import { useEffect } from "react";
import { isBuildHeld, isCompareOff, isEndorsementLoadOff, isImportOff, isRulesOff, isScoreTestOff, isShowCaseOff, isUsageOff } from "../off";
import type { OpenStatus } from "../loop";
import type { LoopView } from "../useLoop";
import type { Endorsements } from "./useEndorsements";
import type { BuildWork } from "./useBuildWork";
import type { LeaveDoor } from "./useLeaveDoor";

// What runs now, and what it turns off. The rules for "off" are in src/jobs/off.ts. The page gives the facts, in two steps,
// because the chat needs the first answers. page-off.ts has the other facts. These reasons are
// not in off.ts yet: what blocks the chat and the microphone (slice 19 Task 21).

type Running = Readonly<{ running: boolean }>;

type Options = {
  view: LoopView["kind"];
  schemeStatus: OpenStatus;
  editBusy: boolean;
  // confirmer also runs during a check of the made-up answer sets. stepRunner does not.
  confirmer: Running;
  stepRunner: Running;
  // An import run waits for the lock of the browser before its Confirm starts. importRun.running covers that wait.
  // An endorsement load waits for the lock of the browser too (writer.running).
  importRun: Running;
  endorsements: Pick<Endorsements, "writer">;
  // Assist continues a write that did not finish.
  resuming: boolean;
  // The page reads or maps a submission.
  submissionRuns: boolean;
  // The bundle export reads the open scheme.
  exportReads: boolean;
  build: Pick<BuildWork, "buildOpen" | "activity">;
  door: LeaveDoor;
};

export function useRunState({ view, schemeStatus, editBusy, confirmer, stepRunner, importRun, endorsements: { writer }, resuming, submissionRuns, exportReads, build: { buildOpen, activity }, door }: Options) {
  const runFacts = {
    editBusy,
    confirming: confirmer.running,
    importRunning: importRun.running,
    endorsementsWriting: writer.running,
    viewRunning: view === "running",
    buildOpen,
    buildRunning: activity.running,
    buildHasResults: activity.results !== undefined || activity.rules !== undefined || activity.ratings !== undefined || activity.documents !== undefined,
  };
  const facts = { ...runFacts, schemeOpening: schemeStatus === "opening", resuming, submissionRuns, exportReads };
  const writes = stepRunner.running || importRun.running || writer.running || resuming;
  // Slice 14 Task 16: the usage page is off while a run is in progress.
  const usageOff = isUsageOff(runFacts);
  // Any run that starts or ends closes the question, because the question was about the work of that moment. The person uses the
  // control again.
  const { stay } = door.leaving;
  useEffect(() => stay(), [usageOff, writes, stay]);
  return {
    facts,
    // A write to SchemeServe runs now.
    writes,
    // "Open or find" during a run opens the scheme search only. The panel in view stays.
    findKeepsPanel: confirmer.running || importRun.running || writer.running || view === "running",
    importOff: isImportOff(runFacts),
    buildHeld: isBuildHeld(runFacts),
    usageOff,
    // While a loop or a Confirm runs, the case chip does nothing.
    showCaseOff: isShowCaseOff(runFacts),
    // It is off while any run is in progress: an open, a scheme edit, or a Confirm.
    compareOff: isCompareOff(facts),
    rulesOff: isRulesOff(runFacts),
    scoreTestOff: isScoreTestOff(facts),
    endorsementLoadOff: isEndorsementLoadOff(facts),
  };
}

export type RunState = ReturnType<typeof useRunState>;
