import { describe, expect, it } from "vitest";
import { closeImportQuestion, closeNoteQuestion, closeNotesFileQuestion, dropFormQuestion, dropQuestion, dropRecordingQuestion, leaveQuestion, loadImportQuestion, newConversationQuestion, readSchemeAgainQuestion, referenceQuestion, removeSubmissionQuestion, type Exit, type ImportWork, type InProgress } from "./leave";

// The question before a click drops work in progress (slice 19 Task 24).

const EXITS: readonly Exit[] = ["panel", "view", "version", "scheme", "page"];
const IMPORT = { choices: 4, notKept: [], kept: true } as const;

// One example of each work, with the first exit that drops it.
const WORK: [keyof InProgress, InProgress, Exit, string][] = [
  ["import", { import: IMPORT }, "panel", "an import with 4 choices"],
  ["import", { import: { choices: 0, notKept: [], kept: false, run: "complete", ratingFiles: 1 } }, "panel", "1 rating file that you did not download"],
  ["endorsementExport", { endorsementExport: true }, "panel", "an endorsement file that you did not download"],
  ["endorsementLoad", { endorsementLoad: 2 }, "panel", "an endorsement load with 2 changed endorsements"],
  ["endorsementRun", { endorsementRun: "running" }, "panel", "an endorsement load that runs now"],
  ["endorsementRun", { endorsementRun: "ended" }, "panel", "the result of an endorsement load"],
  ["answerForm", { answerForm: true }, "panel", "typed answers that you did not use"],
  ["submissionInput", { submissionInput: true }, "panel", "a text that you did not submit"],
  ["cleanCopy", { cleanCopy: true }, "panel", "a clean copy that is not finished"],
  ["personal", { personal: true }, "panel", "a document in Sanitise data"],
  ["specification", { specification: true }, "panel", "a product specification that you did not download"],
  ["tables", { tables: true }, "panel", "export tables that you did not download"],
  ["build", { build: { sections: 3, changes: 0 } }, "view", "a build with 3 sections"],
  ["build", { build: { sections: 0, changes: 0, plan: true } }, "view", "a page plan that you did not build"],
  ["build", { build: { sections: 0, changes: 0, plan: true, running: true } }, "view", "a build that runs now"],
  ["build", { build: { sections: 0, changes: 0, running: true } }, "view", "a build that runs now"],
  ["build", { build: { sections: 0, changes: 0, running: true, reading: true } }, "view", "a document that Assist reads now"],
  ["rules", { rules: { decisions: 2 } }, "view", "a review of the rules with 2 decisions"],
  ["rules", { rules: { decisions: 0 } }, "view", "a review of the rules"],
  ["rules", { rules: { decisions: 2, drafts: 1 } }, "view", "a review of the rules with 2 decisions and 1 wording that you did not use"],
  ["rules", { rules: { decisions: 0, drafts: 2 } }, "view", "a review of the rules with 2 wordings that you did not use"],
  ["rules", { rules: { decisions: 0, questions: 1 } }, "view", "a review of the rules with 1 question that you did not add"],
  ["rules", { rules: { decisions: 2, drafts: 1, questions: 2 } }, "view", "a review of the rules with 2 decisions, 1 wording that you did not use and 2 questions that you did not add"],
  ["rules", { rules: { decisions: 0, questions: 1, running: true } }, "view", "a review of the rules with 1 question that you did not add"],
  ["rules", { rules: { decisions: 0, running: true } }, "view", "rules that Assist reads now"],
  ["rules", { rules: { decisions: 2, running: true } }, "view", "a review of the rules with 2 decisions"],
  ["documents", { documents: 2 }, "view", "2 changes to the documents"],
  ["answerSets", { answerSets: 3 }, "version", "3 answer sets"],
  ["proposal", { proposal: 2 }, "version", "proposal 2 that you did not confirm"],
  ["submission", { submission: { form: false, answers: 2 } }, "scheme", "a submission with 2 answers"],
  ["submission", { submission: { form: false, answers: 0, isEdited: true } }, "scheme", "a submission with your edits"],
  ["ratingFileEdits", { ratingFileEdits: 1 }, "panel", "1 rating file that you edited"],
  ["note", { note: "text" }, "page", "a note that you did not save"],
  ["notesFile", { notesFile: true }, "page", "a file of notes that you did not download"],
  ["message", { message: true }, "page", "a message that you did not send"],
  ["report", { report: true }, "page", "words in a feedback or a problem report"],
  ["write", { write: true }, "page", "a write that runs now"],
];

it.each(WORK)("asks about %s only when the click drops it, and names it", (_kind, work, from, name) => {
  expect(EXITS.filter((exit) => leaveQuestion(exit, work) !== undefined)).toEqual(EXITS.slice(EXITS.indexOf(from)));
  const question = leaveQuestion("page", work)!;
  expect(question.title).toBe(`You have ${name}. Sign out?`);
  expect(question.lines).toHaveLength(1);
});

it.each<InProgress>([
  {},
  { import: { choices: 0, notKept: [], kept: false } },
  { import: { ...IMPORT, run: "complete" } },
  { endorsementLoad: 0, answerSets: 0 },
  { build: { sections: 0, changes: 0 } },
  { submission: { form: true, answers: 0 } },
])("does not ask when nothing is in progress: %j", (work) => {
  expect(EXITS.map((exit) => leaveQuestion(exit, work))).toEqual(EXITS.map(() => undefined));
});

describe("the words", () => {
  it("give one question for all the work of one click", () => {
    const question = leaveQuestion("scheme", { tables: true, submission: { form: false, answers: 0 }, proposal: 1, message: true })!;
    expect(question.title).toBe("You have export tables that you did not download, proposal 1 that you did not confirm and a submission. Leave them?");
    expect(question.lines).toHaveLength(3);
    expect(question).toMatchObject({ stay: "Stay here", leave: "Yes, leave them" });
  });

  it("use them for one work of more than one item", () => {
    expect(leaveQuestion("version", { answerSets: 3 })!).toMatchObject({ title: "You have 3 answer sets. Leave them?", leave: "Yes, leave them" });
    expect(leaveQuestion("version", { answerSets: 1 })!.title).toBe("You have 1 answer set. Leave it?");
  });

  it("name a write one time when the person signs out during an endorsement load", () => {
    expect(leaveQuestion("page", { write: true, endorsementRun: "running" })!.title).toBe("You have a write that runs now. Sign out?");
  });

  it("say that the click replaces or removes the work", () => {
    expect(dropQuestion("replace", { answerSets: 2 })).toMatchObject({ title: "You have 2 answer sets. Replace them?", leave: "Yes, replace them" });
    expect(dropQuestion("remove", { personal: true })).toMatchObject({ title: "You have a document in Sanitise data. Remove it?", leave: "Yes, remove it" });
    expect(dropQuestion("replace", { answerSets: 0 })).toBeUndefined();
  });

  it("say that this browser keeps the import choices only when it has them", () => {
    const line = (work: InProgress["import"]) => leaveQuestion("view", { import: work })!.lines[0];
    expect(line(IMPORT)).toMatch(/This browser keeps your mapping choices.+load the same bundle/);
    expect(line({ ...IMPORT, notKept: ["the target scheme"] })).toMatch(/Assist does not keep the target scheme\.$/);
    expect(line({ ...IMPORT, kept: false })).toBe("The bundle closes, and your choices go.");
    expect(line({ ...IMPORT, run: "open" })).toMatch(/The run summary and the result download go\.$/);
    expect(leaveQuestion("view", { import: { choices: 0, notKept: [], kept: false, run: "open" } })!.title).toBe("You have an import that is not complete. Leave it?");
  });

  it("say that a proposal stays in History, but not after a sign-out", () => {
    expect(leaveQuestion("version", { proposal: 1 })!.lines[0]).toMatch(/stays in History, but you cannot confirm it/);
    expect(leaveQuestion("page", { proposal: 1 })!.lines[0]).not.toMatch(/History/);
  });

  it("are true for a build before an import, after a part of one, and with a problem", () => {
    const [line] = leaveQuestion("view", { build: { sections: 1, changes: 0 } })!.lines;
    expect(line).toMatch(/only whole copy/);
    expect(line).toMatch(/finish its import, or download its bundle/);
    expect(line).toMatch(/only when no problem blocks/);
    expect(leaveQuestion("view", { build: { sections: 0, changes: 1 } })!.title).toBe("You have a build with 1 change. Leave it?");
  });

  it("say how to keep the rules of the review, and that a new file drops it", () => {
    expect(leaveQuestion("view", { rules: { decisions: 1 } })!.lines[0]).toMatch(/To keep the rules that are ready to build, finish the import of the build, or download its bundle/);
    expect(dropQuestion("replace", { rules: { decisions: 1 } })!.title).toBe("You have a review of the rules with 1 decision. Replace it?");
  });

  it("say that a typed question goes, and how to keep it", () => {
    const [line] = leaveQuestion("view", { rules: { decisions: 0, questions: 1 } })!.lines;
    expect(line).toMatch(/To keep a question that you typed, add it first\. No bundle has a question that you did not add\.$/);
    expect(line).not.toMatch(/wording/);
  });

  it("do not say that the build stops when only the reading of the rules stops", () => {
    const { lines } = leaveQuestion("view", { rules: { decisions: 0, running: true } })!;
    expect(lines[0]).toMatch(/^The reading stops/);
    expect(lines[0]).not.toMatch(/build stops/);
  });

  it("say that another reference scheme, or none, drops the build", () => {
    const work = { build: { sections: 3, changes: 0 }, rules: { decisions: 1 } };
    expect(referenceQuestion("change", work)).toMatchObject({ title: "You have a build with 3 sections and a review of the rules with 1 decision. Change the reference scheme?", stay: "Stay here", leave: "Yes, change the reference scheme" });
    expect(referenceQuestion("remove", work)).toMatchObject({ title: expect.stringMatching(/ Remove the reference scheme\?$/), leave: "Yes, remove the reference scheme" });
    expect(referenceQuestion("remove", work)!.lines).toHaveLength(2);
    expect(referenceQuestion("change", { build: { sections: 0, changes: 0 } })).toBeUndefined();
  });

  it("name what a close and a removal do", () => {
    expect(closeImportQuestion({ choices: 0, notKept: [] }, "Lead.")).toBeUndefined();
    expect(closeImportQuestion({ choices: 1, notKept: [] }, "Lead.")).toEqual({ title: "You have an import with 1 choice. Close this import?", lines: ["Lead."], stay: "Stay here", leave: "Yes, close this import" });
    expect(closeImportQuestion({ choices: 0, notKept: [], run: "complete" }, "Lead.")!.title).toBe("You have the result of an import. Close this import?");
    const files = closeImportQuestion({ choices: 0, notKept: [], run: "complete", ratingFiles: 2 }, "Lead.")!;
    expect(files.title).toBe("You have the result of an import and 2 rating files that you did not download. Close this import?");
    expect(files.lines).toHaveLength(2);
    expect(removeSubmissionQuestion({ form: false, answers: 0 })).toBeUndefined();
    // Slice 19 Task 26: the edits of the file viewer are work of the person too.
    expect(removeSubmissionQuestion({ form: false, answers: 0, isEdited: true })).toMatchObject({ title: "You have a submission with your edits. Remove it?", lines: ["The submission and your edits go. Assist keeps no copy."] });
    expect(removeSubmissionQuestion({ form: false, answers: 2, isEdited: true })).toMatchObject({ title: "You have a submission with your edits and 2 answers. Remove it?", lines: ["The submission, your edits, and your answers go. Assist keeps no copy."] });
    expect(removeSubmissionQuestion({ form: true, answers: 1 })).toMatchObject({ title: "You have a quote form with 1 answer. Remove it?", leave: "Yes, remove the form" });
  });
});

// The follow-up of Task 24: a load over a result, and the form of an endorsement row.
describe("the words of a load and of a form", () => {
  it("asks before a load only when the proposal in view shows a result or files that the person did not download", () => {
    const load = (work: Partial<ImportWork>, kept = true) => loadImportQuestion({ choices: 0, notKept: [], ...work, kept });
    expect(load({ choices: 4 })).toBeUndefined();
    expect(load({ run: "complete", ratingFiles: 2 })).toBeUndefined();
    expect(load({ run: "complete", shown: { result: false, ratingFiles: 0 } })).toBeUndefined();
    expect(load({ run: "complete", shown: { result: true, ratingFiles: 0 } })).toMatchObject({ title: "You have the result of an import. Load a bundle?", leave: "Yes, load a bundle" });
    expect(load({ run: "open", shown: { result: true, ratingFiles: 0 } })!.title).toBe("You have the result of an import that is not complete. Load a bundle?");
    const files = load({ run: "complete", shown: { result: true, ratingFiles: 2 } })!;
    expect(files.title).toBe("You have the result of an import and 2 rating files that you did not download. Load a bundle?");
    expect(files.lines).toHaveLength(2);
    expect(files.lines[1]).toMatch(/A later batch of the same bundle keeps the files\./);
  });

  it("asks before a load that drops files that do not show, until the person agreed one time", () => {
    const load = (work: Partial<ImportWork>) => loadImportQuestion({ choices: 0, notKept: [], ...work, kept: true });
    expect(load({ run: "complete", ratingFiles: 2, notAskedFiles: 2 })!.title).toBe("You have 2 rating files that you did not download. Load a bundle?");
    expect(load({ run: "complete", ratingFiles: 2, notAskedFiles: 2, shown: { result: true, ratingFiles: 2 } })!.lines).toHaveLength(2);
  });

  it("does not name a result after a refused run, because there is none", () => {
    const work: ImportWork = { choices: 1, notKept: [], run: "open", isRefused: true };
    expect(leaveQuestion("view", { import: { ...work, kept: true } })!.lines[0]).not.toMatch(/result download/);
    expect(closeImportQuestion(work, "Lead.")!.lines).toEqual(["Lead."]);
  });

  it("asks before a load about choices that browser storage refused", () => {
    expect(loadImportQuestion({ choices: 3, notKept: [], kept: false })).toMatchObject({ title: "You have an import with 3 choices. Load a bundle?", lines: ["This browser did not keep your choices, so they go."] });
    expect(loadImportQuestion({ choices: 3, notKept: [], kept: false, run: "complete" })).toBeUndefined();
    expect(loadImportQuestion({ choices: 1, notKept: ["your choice of the target scheme"], kept: false })).toBeUndefined();
  });

  it("names what the open form of an endorsement holds", () => {
    expect(dropFormQuestion("edit")).toMatchObject({ title: "You have an edit that you did not apply. Remove it?", leave: "Yes, remove it" });
    expect(dropFormQuestion("leave").title).toBe("You have a reason that you did not use. Remove it?");
  });
});

describe("The changes of a rating (slice 12 Part B Task 20)", () => {
  it("ask before a click that closes the build, and not before the import opens over it", () => {
    expect(leaveQuestion("panel", { ratingEdits: 3 })).toBeUndefined();
    expect(leaveQuestion("view", { ratingEdits: 0 })).toBeUndefined();
    expect(leaveQuestion("view", { ratingEdits: 3 })).toMatchObject({ title: "You have a rating with 3 changes. Leave it?", lines: ["Your changes to the rating go. Assist does not keep them."] });
    expect(dropQuestion("remove", { ratingEdits: 1 })).toMatchObject({ title: "You have a rating with 1 change. Remove it?" });
  });
});

describe("A new read of the scheme for a document or for the tables (slice 19)", () => {
  it("asks only when the read drops something", () => {
    expect(readSchemeAgainQuestion({})).toBeUndefined();
    expect(readSchemeAgainQuestion({ summary: undefined, decisions: false })).toBeUndefined();
  });

  it("names the summary, its edits, and the run", () => {
    expect(readSchemeAgainQuestion({ summary: { edits: 0, running: false } })).toEqual({
      title: "You have a summary. Read the scheme again?",
      lines: ["A new read drops the summary. To keep it, download the document first."],
      stay: "Stay here",
      leave: "Yes, read the scheme again",
    });
    expect(readSchemeAgainQuestion({ summary: { edits: 2, running: false } })).toMatchObject({
      title: "You have a summary with 2 edits. Read the scheme again?",
      lines: ["A new read drops the summary and your 2 edits. To keep them, download the document first."],
    });
    expect(readSchemeAgainQuestion({ summary: { edits: 1, running: true } })?.lines).toEqual([
      "The summary runs now. A new read stops it and drops the answers that came.",
      "A new read drops the summary and your 1 edit. To keep them, download the document first.",
    ]);
  });

  it("names the decisions for one insurer", () => {
    expect(readSchemeAgainQuestion({ decisions: true })).toMatchObject({
      title: "You have decisions for one insurer. Read the scheme again?",
      lines: ["A new read drops your answers and decisions for this insurer, and the notes that you picked."],
    });
    expect(readSchemeAgainQuestion({ summary: { edits: 0, running: false }, decisions: true })?.title).toBe("You have a summary and decisions for one insurer. Read the scheme again?");
  });
});

// Slice 19 Task 21.
describe("the questions of the chat, the microphone, and the notes", () => {
  it("names the conversation, says that a reply stops, and says what stays", () => {
    expect(newConversationQuestion(false)).toEqual({
      title: "You have a conversation with Assist. Start a new conversation?",
      lines: ["The messages of the chat go, and Assist keeps no copy. The proposals of this session stay."],
      stay: "Stay here",
      leave: "Yes, start a new conversation",
    });
    expect(newConversationQuestion(true).lines[0]).toMatch(/^The reply that runs now stops\. The messages/);
  });

  it("names the speech with no text, of a whole recording or of one part", () => {
    expect(dropRecordingQuestion()).toMatchObject({ title: "You have speech that has no text yet. Throw it away?", stay: "Stay here", leave: "Yes, throw it away" });
    expect(dropRecordingQuestion(2).title).toBe("You have speech in part 2 that has no text yet. Throw it away?");
  });

  it("names the text of a note, its file, or both", () => {
    expect(closeNoteQuestion({ hasText: true, hasFile: false })).toMatchObject({ title: "You have a note that you did not save. Leave it?", lines: ["The text of the note goes."], leave: "Yes, leave it" });
    expect(closeNoteQuestion({ hasText: false, hasFile: true }).title).toBe("You have a file of notes that you did not download. Leave it?");
    expect(closeNoteQuestion({ hasText: true, hasFile: true })).toMatchObject({ title: "You have a note that you did not save and a file of notes that you did not download. Leave them?", leave: "Yes, leave them" });
    expect(closeNotesFileQuestion()).toMatchObject({ title: "You have a file of notes that you did not download. Throw it away?", stay: "Stay here", leave: "Yes, throw it away" });
  });
});
