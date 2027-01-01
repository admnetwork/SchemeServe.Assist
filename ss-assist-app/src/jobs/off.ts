// Which action is off, and why (slice 19 Task 4). Each UI gives the facts and reads the same answers. This module imports
// nothing from src/ui. Each function takes only the facts that it reads, so a UI can call it before it has all of them.

export type OffFacts = {
  // The session cannot write.
  readOnly: boolean;
  // A scheme edit makes a call.
  editBusy: boolean;
  // A Confirm runs its steps.
  confirming: boolean;
  // An import or an endorsement load runs, or waits for the lock of the browser before its Confirm starts.
  importRunning: boolean;
  endorsementsWriting: boolean;
  // The proposal column shows a run, such as an open of a scheme.
  viewRunning: boolean;
  // The status of the scheme is "opening". It stays "opening" when no scheme is open.
  schemeOpening: boolean;
  buildOpen: boolean;
  // The open build makes a call.
  buildRunning: boolean;
  // The open build has results that are only in this page.
  buildHasResults: boolean;
  // A request in words is in progress.
  composerBusy: boolean;
  // The page reads or maps a submission.
  submissionRuns: boolean;
  // The page holds a submission or a quote form.
  submissionOpen: boolean;
  // The bundle export reads the open scheme.
  exportReads: boolean;
  // Assist continues a write that did not finish.
  resuming: boolean;
  noteSaving: boolean;
  // SchemeServe checks the made-up answer sets.
  bulkChecking: boolean;
};

// The data choice of the chat. Undefined until the person makes it.
type DataFact = Readonly<{ data: "real" | "hide" | undefined }>;
// What code knows of the answers of the submission or the form of the page.
export type ChatFormState = "read" | "reading" | "cleaning" | "not-read";

type Facts<K extends keyof OffFacts> = Readonly<Pick<OffFacts, K>>;
type ImportFacts = Facts<"editBusy" | "confirming" | "importRunning" | "endorsementsWriting" | "viewRunning">;
type BuildFacts = ImportFacts & Facts<"buildOpen" | "buildRunning" | "buildHasResults">;
type CompareFacts = Facts<"editBusy" | "confirming" | "schemeOpening" | "viewRunning">;

export const OFF_TEXT = {
  quoteBusy: "Assist is busy with other work. Wait for it to finish.",
  quoteOpen: "A submission or a form is open. Remove it before you start a new quote.",
  bulkCheck: "The check waits until the other work of the page ends.",
  version: "Assist checks answer sets with SchemeServe. The version cannot change until the check ends.",
  status: "Assist is applying a change. Wait for it to finish.",
  statusUnknown: "Assist cannot read the status of the record, so it cannot judge the change.",
  statusReplaced: "A later pick replaced this proposal. Pick the status again in the case view.",
  statusReadAgain: "Assist read the case again after this proposal. Pick the status again in the case view.",
  bulkRuns: "Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.",
  noApply: "Assist has no way to apply this proposal",
  confirmRuns: "Assist is applying another change. Wait for it to finish.",
  quoteConfirmed: "You confirmed this already.",
  quoteOutdated: "The scheme changed after the check",
  nothingIncluded: "Nothing to confirm",
  editReload: "Load the scheme again before a new save.",
  editOlderBase: "This proposal starts from an earlier load of the scheme. Send the request again.",
  writeWaits: "A write of this scheme did not finish. Continue it or dismiss it before a new write.",
  writeContinues: "Assist continues a write that did not finish. Wait until it ends.",
  notesUndecided: "Decide about the notes first.",
  noteSaves: "Assist saves a note now. Wait for the result.",
  endorsementTyped: "A form has text that you did not use. Use it, or press Cancel in the form.",
  chatData: "Send is off. First choose how the chat uses personal data.",
  chatAndMicrophoneData: "Send and the microphone are off. First choose how the chat uses personal data.",
  // With "Hide personal data", nothing goes out while Assist does not know the personal data of a case that the page opened.
  chatNotHidden: "Assist could not hide the personal data, so it sent nothing to the model. Start a new conversation.",
  chatCaseReading: (caseId: number) => `Assist sent nothing to the model, because it still reads case ${caseId}. Wait until the case is open. Then send the message again.`,
  // isOpen is true while that case is open. A new conversation then does not help.
  chatCaseNotRead: (caseId: number, isOpen: boolean) =>
    `Assist sent nothing to the model. It could not read all of case ${caseId}, so it cannot hide the personal data of that case. Open the case again, or choose "Use real data" and send a new message.${isOpen ? "" : " You can also start a new conversation."}`,
  // The same for the submission of the ingest form (slice 13 Task 20).
  // earlier: the submission is not open now. held: a request of this conversation held this submission, so its removal does not help.
  // cleaning and earlier come only for a submission that a request held.
  chatFormBlocks: (state: Exclude<ChatFormState, "read"> | "earlier", held: boolean) => {
    const cause = { reading: "Assist still works on the submission", cleaning: "Assist has no answers of the submission yet", "not-read": "Assist has no answers of the submission", earlier: "Assist has no answers of an earlier submission" }[state];
    const way = {
      cleaning: 'Finish the clean copy and wait until the answers show, or choose "Use real data".',
      reading: `Wait until the answers show${held ? "" : ", or remove the submission"}.`,
      "not-read": held
        ? 'Answer by hand or map a clean copy, if the panel offers it. You can also remove the submission and start a new conversation, or choose "Use real data".'
        : 'Remove the submission, or choose "Use real data".',
      earlier: 'Start a new conversation, or choose "Use real data".',
    }[state];
    return `Assist sent nothing to the model. ${cause}, so it does not know which personal data to hide. ${way} Then send the message again.`;
  },
  microphoneData: "The microphone is off. First choose how the chat uses personal data.",
  noteRecords: "The microphone of the note is on. Stop it first.",
  messageRecords: "The microphone of the message box is on. Stop it first.",
  noteWorks: "Assist saves the note.",
  noteLoads: "Assist loads the notes.",
} as const;

// "Import a bundle" and "Build from a source" are off while any run is in progress. With no scheme, the open status stays
// "opening", so isCompareOff is no guide.
export function isImportOff(facts: ImportFacts): boolean {
  return facts.editBusy || facts.confirming || facts.importRunning || facts.endorsementsWriting || facts.viewRunning;
}

// The controls that close a build are off while it makes a call, and while an import writes a build that is only in this
// page.
export function isBuildHeld(facts: BuildFacts): boolean {
  return facts.buildOpen && (facts.buildRunning || (isImportOff(facts) && facts.buildHasResults));
}

// The usage page and the personal data panel.
export function isUsageOff(facts: BuildFacts): boolean {
  return isImportOff(facts) || isBuildHeld(facts);
}

// The case chip.
export function isShowCaseOff(facts: BuildFacts): boolean {
  return facts.confirming || facts.viewRunning || isBuildHeld(facts);
}

// "Compare versions", and each panel that needs an open scheme.
export function isCompareOff(facts: CompareFacts): boolean {
  return facts.editBusy || facts.confirming || facts.schemeOpening || facts.viewRunning;
}

// The Rules control of a source card.
export function isRulesOff(facts: Facts<"confirming">): boolean {
  return facts.confirming;
}

// "Start" is off as "Import a bundle" is, and also while a request in words, a submission run, or an export read is in
// progress.
export function isStartOff(facts: BuildFacts & Facts<"composerBusy" | "submissionRuns" | "exportReads">): boolean {
  return isImportOff(facts) || facts.composerBusy || facts.submissionRuns || facts.exportReads || isBuildHeld(facts);
}

// The endorsement load reads through the queue of the export, so an export read turns it off too.
export function isEndorsementLoadOff(facts: CompareFacts & ImportFacts & Facts<"exportReads">): boolean {
  return isCompareOff(facts) || isImportOff(facts) || facts.exportReads;
}

// The endorsement file of the export panel reads through the same queue.
export function isEndorsementExportOff(facts: CompareFacts & Facts<"exportReads">): boolean {
  return isCompareOff(facts) || facts.exportReads;
}

// The submission card of the start page. With no scheme open the status stays "opening", so isCompareOff is no guide.
export function isSubmissionOff(facts: Facts<"editBusy" | "confirming" | "viewRunning">): boolean {
  return facts.editBusy || facts.confirming || facts.viewRunning;
}

// "Open or find".
export function isFindOff(facts: BuildFacts & Facts<"bulkChecking">): boolean {
  return isBuildHeld(facts) || facts.bulkChecking;
}

// The test of the ingestion with a made-up document.
export function isScoreTestOff(facts: CompareFacts & Facts<"resuming">): boolean {
  return isCompareOff(facts) || facts.resuming;
}

// The panel that continues a write that did not finish.
export function isResumeOff(facts: Facts<"readOnly" | "noteSaving">): boolean {
  return facts.readOnly || facts.noteSaving;
}

// "Remove the submission". The run of a quote, and the write of a new value of a list, read the submission.
export function isSubmissionRemoveOff({ quoteRuns, addingValue }: Readonly<{ quoteRuns: boolean; addingValue: boolean }>): boolean {
  return quoteRuns || addingValue;
}

// The mapping of a submission that has none. offer.off is the reason of the offer itself.
export function isMapOff({ offer, confirming }: Readonly<{ offer: Readonly<{ off?: string }> }> & Facts<"confirming">): boolean {
  return offer.off !== undefined || confirming;
}

// Why the read is off. "work": a write or an open, which also stops a read that runs. "note": the save of a note. A read that runs
// goes on, and the document gives a gap. "export": the export reads the scheme. A read that runs goes on.
export type SpecificationOff = "work" | "note" | "export";

// The product specification and the tables. The panel has the words for each reason.
export function specificationOff(facts: CompareFacts & ImportFacts & Facts<"resuming" | "noteSaving" | "exportReads">): SpecificationOff | undefined {
  if (isCompareOff(facts) || isImportOff(facts) || facts.resuming) return "work";
  if (facts.noteSaving) return "note";
  return facts.exportReads ? "export" : undefined;
}

// Each function below gives the reason, or undefined when the action is on.

// "Get quote". The page holds one submission or form, so an open one turns the button off.
export function getQuoteOffReason(facts: CompareFacts & Facts<"submissionOpen">): string | undefined {
  if (facts.submissionOpen) return OFF_TEXT.quoteOpen;
  return isCompareOff(facts) ? OFF_TEXT.quoteBusy : undefined;
}

// The check of the made-up answer sets.
export function bulkCheckOffReason(facts: ImportFacts & Facts<"resuming">): string | undefined {
  return isImportOff(facts) || facts.resuming ? OFF_TEXT.bulkCheck : undefined;
}

// The Confirm of an endorsement load. It writes the rows as they show, without the text of an open form.
// typed: a form has text that the person did not use. Only that panel knows it, so it is not in OffFacts.
export function endorsementConfirmOffReason({ typed }: Readonly<{ typed: boolean }>): string | undefined {
  return typed ? OFF_TEXT.endorsementTyped : undefined;
}

// The version of the open scheme.
export function versionOffReason(facts: Facts<"bulkChecking">): string | undefined {
  return facts.bulkChecking ? OFF_TEXT.version : undefined;
}

// The status picker of a case.
export function statusOffReason(facts: Facts<"confirming">): string | undefined {
  return facts.confirming ? OFF_TEXT.status : undefined;
}

// A status proposal with no status text of the record. The read-back then has nothing to compare with.
export function statusUnknownReason({ status }: Readonly<{ status: string | null }>): string | undefined {
  return status === null ? OFF_TEXT.statusUnknown : undefined;
}

// A status proposal that is out of date. replaced: the person picked a status again. readAgain: its case is no longer the
// open case, for example after a new read. The first reason counts.
export function statusOutdatedReason({ replaced, readAgain }: Readonly<{ replaced: boolean; readAgain: boolean }>): string | undefined {
  if (replaced) return OFF_TEXT.statusReplaced;
  return readAgain ? OFF_TEXT.statusReadAgain : undefined;
}

// The Confirm of a status change. outdated is the reason of statusOutdatedReason. The first reason counts.
export function statusConfirmOffReason({ outdated, ...facts }: Readonly<{ outdated: string | undefined }> & Facts<"bulkChecking" | "confirming">): string | undefined {
  if (facts.bulkChecking) return OFF_TEXT.bulkRuns;
  return facts.confirming ? OFF_TEXT.confirmRuns : outdated;
}

// The Confirm of the view of a proposal. issues are those of validateProposal. included: the count of the steps that run.
// canApply: Assist has the steps of the proposal, in a session that can write. waits: a reason for now, such as that of
// editConfirmOffReason or statusConfirmOffReason. The first reason counts.
export function proposalConfirmOffReason({ included, issues, canApply, waits }: Readonly<{ included: number; issues: readonly Readonly<{ blocking: boolean; title: string }>[]; canApply: boolean; waits: string | undefined }>): string | undefined {
  if (included === 0) return OFF_TEXT.nothingIncluded;
  const blocking = issues.find((issue) => issue.blocking);
  if (blocking) return blocking.title;
  if (issues.length > 0 || !canApply) return OFF_TEXT.noApply;
  return waits || undefined;
}

// What the proposal of a scheme edit gives for its Confirm. canApply: it has steps, in a session that can write.
export type EditConfirmFacts = Readonly<{
  canApply: boolean;
  // A save with an unknown outcome retired the base of the proposal, so no proposal from it can race that save.
  retired: boolean;
  // The proposal starts from the open base. A proposal from an older base would undo a later save.
  current: boolean;
  // The scheme has a write that did not finish.
  writeWaits: boolean;
  // The notes of the scheme need a decision that the person did not make.
  notesUndecided: boolean;
  // The proposal has the notes step. It replaces the table that a save of the note editor also replaces.
  movesNotes: boolean;
}>;

// The Confirm of a scheme edit. One run goes at a time. The first reason counts.
export function editConfirmOffReason(facts: EditConfirmFacts & Facts<"bulkChecking" | "confirming" | "resuming" | "noteSaving">): string | undefined {
  if (facts.bulkChecking) return OFF_TEXT.bulkRuns;
  if (facts.confirming) return OFF_TEXT.confirmRuns;
  if (!facts.canApply) return undefined;
  if (facts.retired) return OFF_TEXT.editReload;
  if (!facts.current) return OFF_TEXT.editOlderBase;
  // The write that continues can be of another scheme, which the person cannot continue or dismiss here.
  if (facts.resuming) return OFF_TEXT.writeContinues;
  if (facts.writeWaits) return OFF_TEXT.writeWaits;
  if (facts.notesUndecided) return OFF_TEXT.notesUndecided;
  return facts.movesNotes && facts.noteSaving ? OFF_TEXT.noteSaves : undefined;
}

// The Confirm of a quote, an adjustment, or a renewal. finished: the run of the confirmed proposal ended. issues are those of validateProposal. The first reason counts.
export function quoteConfirmOffReason(facts: Readonly<{ issues: readonly Readonly<{ blocking: boolean; title: string }>[]; steps: number; outdated: boolean; finished: boolean }> & Facts<"confirming">): string | undefined {
  if (facts.finished) return OFF_TEXT.quoteConfirmed;
  const blocking = facts.issues.find((issue) => issue.blocking);
  if (blocking) return blocking.title;
  if (facts.issues.length > 0 || facts.steps === 0) return OFF_TEXT.noApply;
  if (facts.outdated) return OFF_TEXT.quoteOutdated;
  return facts.confirming ? OFF_TEXT.confirmRuns : undefined;
}

// "Make" of the answer sets. New sets would replace the sets that SchemeServe checks now.
export function makeSetsOffReason(facts: Facts<"bulkChecking">): string | undefined {
  return facts.bulkChecking ? OFF_TEXT.bulkRuns : undefined;
}

// The chat, before the person makes the data choice.
export function chatOffReason({ data }: DataFact): string | undefined {
  return data === undefined ? OFF_TEXT.chatData : undefined;
}

// Send of the message box. reason: why the composer sends nothing now. voiceBusy: a recording has no text yet.
export function isSendOff({ composerBusy, reason, voiceBusy, text }: Facts<"composerBusy"> & Readonly<{ reason: string | undefined; voiceBusy: boolean; text: string }>): boolean {
  return composerBusy || reason !== undefined || voiceBusy || text.trim() === "";
}

// Why no hidden text can go to the model now, with "Hide personal data". The first reason counts.
export type ChatHideFacts = Readonly<{
  // A read of the values that code hides did not fail.
  knowsValues: boolean;
  readingCase: number | undefined;
  // A case of this conversation that Assist could not read in full.
  unreadCase: Readonly<{ caseId: number; isOpen: boolean }> | undefined;
  // A request held an earlier submission, and code does not know its answers.
  isEarlierFormHeld: boolean;
  // isHeld: a request of this conversation held this submission.
  form: Readonly<{ state: ChatFormState; isHeld: boolean }> | undefined;
}>;

export function chatHideOffReason({ knowsValues, readingCase, unreadCase, isEarlierFormHeld, form }: ChatHideFacts): string | undefined {
  if (!knowsValues) return OFF_TEXT.chatNotHidden;
  if (readingCase !== undefined) return OFF_TEXT.chatCaseReading(readingCase);
  if (form?.state === "reading") return OFF_TEXT.chatFormBlocks("reading", form.isHeld);
  if (unreadCase) return OFF_TEXT.chatCaseNotRead(unreadCase.caseId, unreadCase.isOpen);
  // The way out for an earlier submission is a new conversation, whatever is open now.
  if (isEarlierFormHeld) return OFF_TEXT.chatFormBlocks("earlier", true);
  return form && form.state !== "read" && (form.isHeld || form.state === "not-read") ? OFF_TEXT.chatFormBlocks(form.state, form.isHeld) : undefined;
}

// The microphone of the message box.
export function microphoneOffReason({ data, noteRecords }: DataFact & Readonly<{ noteRecords: boolean }>): string | undefined {
  if (data === undefined) return OFF_TEXT.microphoneData;
  return noteRecords ? OFF_TEXT.noteRecords : undefined;
}

// The microphone of a note. noteWorks: the editor saves or loads.
export function noteMicrophoneOffReason({ messageRecords, noteWorks }: Readonly<{ messageRecords: boolean; noteWorks: "save" | "load" | undefined }>): string | undefined {
  if (messageRecords) return OFF_TEXT.messageRecords;
  if (noteWorks === undefined) return undefined;
  return noteWorks === "save" ? OFF_TEXT.noteWorks : OFF_TEXT.noteLoads;
}

// The audio of the message box. It has the rules of the chat: no audio goes out before the data choice, and none with "Hide
// personal data" while the chat cannot hide the text.
export function audioOffReason({ data, chatOn, whyNotHidden }: DataFact & Readonly<{ chatOn: boolean; whyNotHidden: () => string | undefined }>): string | undefined {
  if (!chatOn) return undefined;
  if (data === undefined) return OFF_TEXT.microphoneData;
  return data === "hide" ? whyNotHidden() : undefined;
}
