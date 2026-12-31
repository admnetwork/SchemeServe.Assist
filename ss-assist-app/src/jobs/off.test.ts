import { describe, expect, it } from "vitest";
import {
  audioOffReason,
  bulkCheckOffReason,
  chatHideOffReason,
  chatOffReason,
  editConfirmOffReason,
  getQuoteOffReason,
  isBuildHeld,
  isCompareOff,
  isEndorsementExportOff,
  isEndorsementLoadOff,
  isFindOff,
  isImportOff,
  isMapOff,
  isResumeOff,
  isRulesOff,
  isScoreTestOff,
  isSendOff,
  isShowCaseOff,
  isStartOff,
  isSubmissionOff,
  isSubmissionRemoveOff,
  isUsageOff,
  microphoneOffReason,
  noteMicrophoneOffReason,
  specificationOff,
  statusConfirmOffReason,
  statusOffReason,
  statusOutdatedReason,
  statusUnknownReason,
  endorsementConfirmOffReason,
  OFF_TEXT,
  proposalConfirmOffReason,
  quoteConfirmOffReason,
  versionOffReason,
  type OffFacts,
  makeSetsOffReason,
} from "./off";

// Each rule for "off" against a table of facts. The tables come from the expressions that LoopWorkspace.tsx had before
// slice 19 Task 4.

const IDLE: OffFacts = {
  readOnly: false,
  editBusy: false,
  confirming: false,
  importRunning: false,
  endorsementsWriting: false,
  viewRunning: false,
  schemeOpening: false,
  buildOpen: false,
  buildRunning: false,
  buildHasResults: false,
  composerBusy: false,
  submissionRuns: false,
  submissionOpen: false,
  exportReads: false,
  resuming: false,
  noteSaving: false,
  bulkChecking: false,
};
type Fact = keyof OffFacts;
const FACTS = Object.keys(IDLE) as Fact[];
const facts = (...on: Fact[]): OffFacts => ({ ...IDLE, ...Object.fromEntries(on.map((fact) => [fact, true])) });

// The facts that turn an action off when no other fact is true.
const IMPORT: Fact[] = ["editBusy", "confirming", "importRunning", "endorsementsWriting", "viewRunning"];
const COMPARE: Fact[] = ["editBusy", "confirming", "schemeOpening", "viewRunning"];
const either = (...lists: Fact[][]) => [...new Set(lists.flat())];

const RULES: [string, (facts: OffFacts) => boolean, Fact[]][] = [
  ["import and build", isImportOff, IMPORT],
  ["usage and personal data", isUsageOff, IMPORT],
  ["show the case", isShowCaseOff, ["confirming", "viewRunning"]],
  ["compare, export, and the panels of a scheme", isCompareOff, COMPARE],
  ["the rules card", isRulesOff, ["confirming"]],
  ["start", isStartOff, either(IMPORT, ["composerBusy", "submissionRuns", "exportReads"])],
  ["load endorsements", isEndorsementLoadOff, either(COMPARE, IMPORT, ["exportReads"])],
  ["export endorsements", isEndorsementExportOff, either(COMPARE, ["exportReads"])],
  ["the submission card", isSubmissionOff, ["editBusy", "confirming", "viewRunning"]],
  ["open or find", isFindOff, ["bulkChecking"]],
  ["the test of the ingestion", isScoreTestOff, either(COMPARE, ["resuming"])],
  ["continue a write", isResumeOff, ["readOnly", "noteSaving"]],
  // An open build alone holds nothing.
  ["the controls that close a build", isBuildHeld, []],
];

describe("the rules with no reason", () => {
  it.each(RULES)("%s: each fact alone", (_name, isOff, on) => {
    expect(isOff(IDLE)).toBe(false);
    expect(FACTS.filter((fact) => isOff(facts(fact))).sort()).toEqual([...on].sort());
  });
});

describe("an open build", () => {
  it("is held while it makes a call", () => {
    expect(isBuildHeld(facts("buildOpen", "buildRunning"))).toBe(true);
    expect(isBuildHeld(facts("buildRunning", "buildHasResults"))).toBe(false);
  });

  it.each(IMPORT)("is held by %s only when it has results", (fact) => {
    expect(isBuildHeld(facts("buildOpen", "buildHasResults", fact))).toBe(true);
    expect(isBuildHeld(facts("buildOpen", fact))).toBe(false);
    expect(isBuildHeld(facts("buildHasResults", fact))).toBe(false);
  });

  it("is not held by its results alone", () => {
    expect(isBuildHeld(facts("buildOpen", "buildHasResults"))).toBe(false);
  });

  it("turns off each control that closes it, and no other action", () => {
    const held = facts("buildOpen", "buildRunning");
    expect(RULES.filter(([, isOff]) => isOff(held)).map(([name]) => name)).toEqual([
      "usage and personal data",
      "show the case",
      "start",
      "open or find",
      "the controls that close a build",
    ]);
  });
});

describe("the rules with a reason", () => {
  const BUSY = "Assist is busy with other work. Wait for it to finish.";
  const FORM = "A submission or a form is open. Remove it before you start a new quote.";
  const CHECK = "The check waits until the other work of the page ends.";
  const VERSION = "Assist checks answer sets with SchemeServe. The version cannot change until the check ends.";
  const STATUS = "Assist is applying a change. Wait for it to finish.";
  const all = (list: Fact[], reason: string) => Object.fromEntries(list.map((fact) => [fact, reason]));

  const REASONS: [string, (facts: OffFacts) => string | undefined, Partial<Record<Fact, string>>][] = [
    ["get a quote", getQuoteOffReason, { ...all(COMPARE, BUSY), submissionOpen: FORM }],
    ["check the answer sets", bulkCheckOffReason, all([...IMPORT, "resuming"], CHECK)],
    ["change the version", versionOffReason, { bulkChecking: VERSION }],
    ["set a status", statusOffReason, { confirming: STATUS }],
    ["the product specification and the tables", specificationOff, { ...all(either(COMPARE, IMPORT, ["resuming"]), "work"), noteSaving: "note", exportReads: "export" }],
  ];

  it.each(REASONS)("%s: the reason of each fact alone", (_name, reasonOf, expected) => {
    expect(reasonOf(IDLE)).toBeUndefined();
    const found = FACTS.flatMap((fact) => {
      const reason = reasonOf(facts(fact));
      return reason === undefined ? [] : [[fact, reason]];
    });
    expect(Object.fromEntries(found)).toEqual(expected);
  });

  it("names the open form before other work", () => {
    expect(getQuoteOffReason(facts("submissionOpen", "confirming"))).toBe(FORM);
  });

  it("gives other work first, then a note, then the export", () => {
    expect(specificationOff(facts("confirming", "noteSaving", "exportReads"))).toBe("work");
    expect(specificationOff(facts("noteSaving", "exportReads"))).toBe("note");
  });
});

it("turns the Confirm of an endorsement load off while a form has text that is not used", () => {
  expect(endorsementConfirmOffReason({ typed: true })).toBe(OFF_TEXT.endorsementTyped);
  expect(endorsementConfirmOffReason({ typed: false })).toBeUndefined();
});

describe("the Confirm of a status change", () => {
  const BULK = "Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.";
  const RUNS = "Assist is applying another change. Wait for it to finish.";
  const REPLACED = "A later pick replaced this proposal. Pick the status again in the case view.";
  const READ_AGAIN = "Assist read the case again after this proposal. Pick the status again in the case view.";

  it("is off for a record with no status text", () => {
    expect(statusUnknownReason({ status: null })).toBe("Assist cannot read the status of the record, so it cannot judge the change.");
    expect(statusUnknownReason({ status: "Quotation" })).toBeUndefined();
  });

  it("is off after a later pick", () => {
    expect(statusOutdatedReason({ replaced: false, readAgain: false })).toBeUndefined();
    expect(statusOutdatedReason({ replaced: true, readAgain: false })).toBe(REPLACED);
  });

  it("is off after a new read of the case, and names a later pick first", () => {
    expect(statusOutdatedReason({ replaced: false, readAgain: true })).toBe(READ_AGAIN);
    expect(statusOutdatedReason({ replaced: true, readAgain: true })).toBe(REPLACED);
  });

  it("is off while SchemeServe checks answer sets, while another run goes, and for an old proposal", () => {
    const READY = { bulkChecking: false, confirming: false, outdated: undefined };
    expect(statusConfirmOffReason(READY)).toBeUndefined();
    expect(statusConfirmOffReason({ ...READY, bulkChecking: true })).toBe(BULK);
    expect(statusConfirmOffReason({ ...READY, confirming: true })).toBe(RUNS);
    expect(statusConfirmOffReason({ ...READY, outdated: REPLACED })).toBe(REPLACED);
  });

  it("gives the check first, then the other run, then the old proposal", () => {
    expect(statusConfirmOffReason({ bulkChecking: true, confirming: true, outdated: REPLACED })).toBe(BULK);
    expect(statusConfirmOffReason({ bulkChecking: false, confirming: true, outdated: REPLACED })).toBe(RUNS);
  });
});

describe("the Confirm of a scheme edit", () => {
  const READY = { bulkChecking: false, confirming: false, canApply: true, retired: false, current: true, writeWaits: false, resuming: false, notesUndecided: false, movesNotes: false, noteSaving: false };
  const BLOCKED = "A write of this scheme did not finish. Continue it or dismiss it before a new write.";
  const CONTINUES = "Assist continues a write that did not finish. Wait until it ends.";
  // Each reason, in the order in which the first one counts.
  const REASONS: [string, Partial<typeof READY>, string | undefined][] = [
    ["a check of answer sets runs", { bulkChecking: true }, "Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it."],
    ["another run is in work", { confirming: true }, "Assist is applying another change. Wait for it to finish."],
    ["the proposal has nothing to apply, so it has its own reason", { canApply: false }, undefined],
    ["an unclear save retired the base", { retired: true }, "Load the scheme again before a new save."],
    ["the proposal starts from an older base", { current: false }, "This proposal starts from an earlier load of the scheme. Send the request again."],
    ["Assist continues a write of this or another scheme", { resuming: true }, CONTINUES],
    ["a write of the scheme did not finish", { writeWaits: true }, BLOCKED],
    ["the notes need a decision", { notesUndecided: true }, "Decide about the notes first."],
    ["a note saves, and the proposal moves the notes", { movesNotes: true, noteSaving: true }, "Assist saves a note now. Wait for the result."],
  ];

  it("is on with no fact, and while a note saves that the proposal does not move", () => {
    expect(editConfirmOffReason(READY)).toBeUndefined();
    expect(editConfirmOffReason({ ...READY, noteSaving: true })).toBeUndefined();
    expect(editConfirmOffReason({ ...READY, movesNotes: true })).toBeUndefined();
  });

  it.each(REASONS)("%s", (_name, fact, reason) => {
    expect(editConfirmOffReason({ ...READY, ...fact })).toBe(reason);
  });

  it("gives the first reason of the list when it and each later one apply", () => {
    const found = REASONS.map((_, index) => editConfirmOffReason({ ...READY, ...Object.assign({}, ...REASONS.slice(index).map(([, fact]) => fact)) }));
    expect(found).toEqual(REASONS.map(([, , reason]) => reason));
  });
});

describe("the Confirm of the view of a proposal", () => {
  const READY = { included: 1, issues: [], canApply: true, waits: undefined };
  const stops = { title: "A check failed", blocking: true };
  const note = { title: "A note", blocking: false };

  it("is on only with a step, no issue, a way to apply it, and no other work", () => {
    expect(proposalConfirmOffReason(READY)).toBeUndefined();
    expect(proposalConfirmOffReason({ ...READY, included: 0 })).toBe("Nothing to confirm");
    expect(proposalConfirmOffReason({ ...READY, issues: [note, stops] })).toBe("A check failed");
    expect(proposalConfirmOffReason({ ...READY, issues: [note] })).toBe("Assist has no way to apply this proposal");
    expect(proposalConfirmOffReason({ ...READY, canApply: false })).toBe("Assist has no way to apply this proposal");
    expect(proposalConfirmOffReason({ ...READY, waits: "Other work" })).toBe("Other work");
  });

  it("gives the steps first, then the issue, then the way to apply it", () => {
    expect(proposalConfirmOffReason({ included: 0, issues: [stops], canApply: false, waits: "Other work" })).toBe("Nothing to confirm");
    expect(proposalConfirmOffReason({ included: 1, issues: [stops], canApply: false, waits: "Other work" })).toBe("A check failed");
    expect(proposalConfirmOffReason({ included: 1, issues: [], canApply: false, waits: "Other work" })).toBe("Assist has no way to apply this proposal");
  });
});

describe("the Confirm of a quote", () => {
  const READY = { issues: [], steps: 1, outdated: false, confirming: false, finished: false };
  const stops = { title: "A decision is open", blocking: true };
  const note = { title: "A note", blocking: false };

  it("is on only with no issue, a step, a current check, and no other run", () => {
    expect(quoteConfirmOffReason(READY)).toBeUndefined();
    expect(quoteConfirmOffReason({ ...READY, issues: [note, stops] })).toBe("A decision is open");
    expect(quoteConfirmOffReason({ ...READY, issues: [note] })).toBe("Assist has no way to apply this proposal");
    expect(quoteConfirmOffReason({ ...READY, steps: 0 })).toBe("Assist has no way to apply this proposal");
    expect(quoteConfirmOffReason({ ...READY, outdated: true })).toBe("The scheme changed after the check");
    expect(quoteConfirmOffReason({ ...READY, confirming: true })).toBe("Assist is applying another change. Wait for it to finish.");
  });

  it("is off after the run of the proposal", () => {
    expect(quoteConfirmOffReason({ ...READY, issues: [stops], finished: true })).toBe("You confirmed this already.");
  });

  it("gives the issue first, then the old check, then the other run", () => {
    expect(quoteConfirmOffReason({ issues: [stops], steps: 0, outdated: true, confirming: true, finished: false })).toBe("A decision is open");
    expect(quoteConfirmOffReason({ ...READY, outdated: true, confirming: true })).toBe("The scheme changed after the check");
  });
});

it("keeps a submission while its quote runs or a value of a list saves", () => {
  expect(isSubmissionRemoveOff({ quoteRuns: false, addingValue: false })).toBe(false);
  expect([isSubmissionRemoveOff({ quoteRuns: true, addingValue: false }), isSubmissionRemoveOff({ quoteRuns: false, addingValue: true })]).toEqual([true, true]);
});

it("turns the mapping off for the reason of its offer, or while a Confirm runs", () => {
  expect(isMapOff({ offer: {}, confirming: false })).toBe(false);
  expect([isMapOff({ offer: { off: "The person gave answers." }, confirming: false }), isMapOff({ offer: {}, confirming: true })]).toEqual([true, true]);
});

it("turns off a new Make of answer sets while SchemeServe checks the sets, and says why", () => {
  expect(makeSetsOffReason({ bulkChecking: false })).toBeUndefined();
  expect(makeSetsOffReason({ bulkChecking: true })).toBe("Assist checks answer sets with SchemeServe now. Wait until the check ends, or stop it.");
});

describe("the chat", () => {
  const SEND = "Send is off. First choose how the chat uses personal data.";
  const NOT_HIDDEN = "Assist could not hide the personal data, so it sent nothing to the model. Start a new conversation.";

  it("is off until the person makes the data choice", () => {
    expect(chatOffReason({ data: undefined })).toBe(SEND);
    expect(chatOffReason({ data: "real" })).toBeUndefined();
    expect(chatOffReason({ data: "hide" })).toBeUndefined();
  });

  it("sends nothing while a request runs, with a reason to wait, while a recording has no text, and with no words", () => {
    const READY = { composerBusy: false, reason: undefined, voiceBusy: false, text: "Which trades?" };
    expect(isSendOff(READY)).toBe(false);
    expect([{ composerBusy: true }, { reason: SEND }, { voiceBusy: true }, { text: " \n" }].map((fact) => isSendOff({ ...READY, ...fact }))).toEqual([true, true, true, true]);
  });

  // With "Hide personal data". Each reason, in the order in which the first one counts.
  const READY = { knowsValues: true, readingCase: undefined, unreadCase: undefined, isEarlierFormHeld: false, form: undefined };
  const REASONS: [string, Partial<Parameters<typeof chatHideOffReason>[0]>, string][] = [
    ["a read of the known values failed", { knowsValues: false }, NOT_HIDDEN],
    ["a case opens", { readingCase: 7 }, "Assist sent nothing to the model, because it still reads case 7. Wait until the case is open. Then send the message again."],
    ["Assist works on the submission", { form: { state: "reading", isHeld: false } }, "Assist sent nothing to the model. Assist still works on the submission, so it does not know which personal data to hide. Wait until the answers show, or remove the submission. Then send the message again."],
    ["a case is not read in full", { unreadCase: { caseId: 7, isOpen: true } }, 'Assist sent nothing to the model. It could not read all of case 7, so it cannot hide the personal data of that case. Open the case again, or choose "Use real data" and send a new message.'],
    ["an earlier submission has no answers", { isEarlierFormHeld: true }, 'Assist sent nothing to the model. Assist has no answers of an earlier submission, so it does not know which personal data to hide. Start a new conversation, or choose "Use real data". Then send the message again.'],
    ["the submission has no answers", { form: { state: "not-read", isHeld: false } }, 'Assist sent nothing to the model. Assist has no answers of the submission, so it does not know which personal data to hide. Remove the submission, or choose "Use real data". Then send the message again.'],
  ];

  it.each(REASONS)("does not hide the text when %s", (_name, fact, reason) => {
    expect(chatHideOffReason({ ...READY, ...fact })).toBe(reason);
  });

  it("gives the first reason of the list when it and each later one apply", () => {
    const found = REASONS.map((_, index) => chatHideOffReason({ ...READY, ...Object.assign({}, ...REASONS.slice(index).reverse().map(([, fact]) => fact)) }));
    expect(found).toEqual(REASONS.map(([, , reason]) => reason));
  });

  it("can hide the text with no case and no submission, with the answers of one, and during a clean copy that no request held", () => {
    expect(chatHideOffReason(READY)).toBeUndefined();
    expect(chatHideOffReason({ ...READY, form: { state: "read", isHeld: true } })).toBeUndefined();
    expect(chatHideOffReason({ ...READY, form: { state: "cleaning", isHeld: false } })).toBeUndefined();
    expect(chatHideOffReason({ ...READY, form: { state: "cleaning", isHeld: true } })).toContain("Finish the clean copy");
  });
});

describe("the microphone", () => {
  const FIRST = "The microphone is off. First choose how the chat uses personal data.";

  it("of the message box is off until the data choice, and then while a note records", () => {
    expect(microphoneOffReason({ data: "real", noteRecords: false })).toBeUndefined();
    expect(microphoneOffReason({ data: undefined, noteRecords: true })).toBe(FIRST);
    expect(microphoneOffReason({ data: "hide", noteRecords: true })).toBe("The microphone of the note is on. Stop it first.");
  });

  it("of a note is off while the message box records, and while the note saves", () => {
    expect(noteMicrophoneOffReason({ messageRecords: false, noteWorks: undefined })).toBeUndefined();
    expect(noteMicrophoneOffReason({ messageRecords: true, noteWorks: "save" })).toBe("The microphone of the message box is on. Stop it first.");
    expect(noteMicrophoneOffReason({ messageRecords: false, noteWorks: "save" })).toBe("Assist saves the note.");
    expect(noteMicrophoneOffReason({ messageRecords: false, noteWorks: "load" })).toBe("Assist loads the notes.");
  });

  it("sends no audio before the data choice, and none with hidden data while the chat cannot hide the text", () => {
    const why = () => "The chat cannot hide it.";
    expect(audioOffReason({ data: undefined, chatOn: true, whyNotHidden: why })).toBe(FIRST);
    expect(audioOffReason({ data: "hide", chatOn: true, whyNotHidden: why })).toBe("The chat cannot hide it.");
    expect(audioOffReason({ data: "hide", chatOn: true, whyNotHidden: () => undefined })).toBeUndefined();
    expect(audioOffReason({ data: "real", chatOn: true, whyNotHidden: why })).toBeUndefined();
    // With no chat, the text goes to no chat.
    expect(audioOffReason({ data: undefined, chatOn: false, whyNotHidden: why })).toBeUndefined();
  });
});
