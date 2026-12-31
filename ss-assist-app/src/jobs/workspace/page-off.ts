import {
  bulkCheckOffReason,
  isEndorsementExportOff,
  isFindOff,
  isResumeOff,
  isStartOff,
  isSubmissionOff,
  specificationOff,
  statusOffReason,
  versionOffReason,
  type OffFacts,
} from "../off";

// The answers of src/jobs/off.ts for the controls of the page, from each fact of this render.
export const pageOff = (facts: OffFacts) => ({
  // "Start" in the subject bar (slice 7 Task 16). It is off as "Import a bundle" is, and also while a request in words, a
  // submission run, or an export read is in progress.
  startOff: isStartOff(facts),
  // The submission card is off while a run is in progress.
  submissionOff: isSubmissionOff(facts),
  findOff: isFindOff(facts),
  resumeOff: isResumeOff(facts),
  // It reads through the queue of the bundle export, so Read is off while a bundle read runs.
  endorsementExportOff: isEndorsementExportOff(facts),
  specification: specificationOff(facts),
  bulkCheckReason: bulkCheckOffReason(facts),
  statusReason: statusOffReason(facts),
  versionReason: versionOffReason(facts),
});
