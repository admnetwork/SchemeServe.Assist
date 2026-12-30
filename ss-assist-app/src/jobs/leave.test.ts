import { describe, expect, it } from "vitest";
import { closeImportQuestion, dropFormQuestion, dropQuestion, leaveQuestion, loadImportQuestion, removeSubmissionQuestion, type Exit, type InProgress } from "./leave";

// The question before a click drops work in progress (slice 19 Task 24).

const EXITS: readonly Exit[] = ["panel", "view", "version", "scheme", "page"];
const IMPORT = { choices: 4, notKept: [], kept: true } as const;

// One example of each work, with the first exit that drops it.
const WORK: [keyof InProgress, InProgress, Exit, string][] = [
  ["import", { import: IMPORT }, "panel", "an import with 4 choices"],
  ["import", { import: { choices: 0, notKept: [], kept: false, run: "complete", ratingFiles: 1 } }, "panel", "1 rating file that you did not download"],
  ["exports", { exports: 1 }, "panel", "an export with 1 changed choice"],
  ["endorsementExport", { endorsementExport: true }, "panel", "an endorsement file that you did not download"],
  ["endorsementLoad", { endorsementLoad: 2 }, "panel", "an endorsement load with 2 changed endorsements"],
  ["endorsementRun", { endorsementRun: "running" }, "panel", "an endorsement load that runs now"],
  ["endorsementRun", { endorsementRun: "ended" }, "panel", "the result of an endorsement load"],
  ["answerForm", { answerForm: true }, "panel", "changed choices for answer sets"],
  ["submissionInput", { submissionInput: true }, "panel", "a text or a file that you did not submit"],
  ["cleanCopy", { cleanCopy: true }, "panel", "a clean copy that is not finished"],
  ["personal", { personal: true }, "panel", "a document in Sanitise data"],
  ["specification", { specification: true }, "panel", "a product specification that you did not download"],
  ["tables", { tables: true }, "panel", "export tables that you did not download"],
  ["build", { build: { sections: 3, changes: 0 } }, "view", "a build with 3 sections"],
  ["build", { build: { sections: 0, changes: 0, running: true } }, "view", "a build that runs now"],
  ["build", { build: { sections: 0, changes: 0, running: true, reading: true } }, "view", "a document that Assist reads now"],
  ["answerSets", { answerSets: 3 }, "version", "3 answer sets"],
  ["proposal", { proposal: 2 }, "version", "proposal 2 that you did not confirm"],
  ["status", { status: 3 }, "scheme", "proposal 3 that you did not confirm"],
  ["submission", { submission: { form: false, answers: 2 } }, "scheme", "a submission with 2 answers"],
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
  { exports: 0, endorsementLoad: 0, answerSets: 0 },
  { build: { sections: 0, changes: 0 } },
  { submission: { form: true, answers: 0 } },
])("does not ask when nothing is in progress: %j", (work) => {
  expect(EXITS.map((exit) => leaveQuestion(exit, work))).toEqual(EXITS.map(() => undefined));
});

describe("the words", () => {
  it("give one question for all the work of one click", () => {
    const question = leaveQuestion("scheme", { exports: 2, submission: { form: false, answers: 0 }, proposal: 1, message: true })!;
    expect(question.title).toBe("You have an export with 2 changed choices, proposal 1 that you did not confirm and a submission. Leave them?");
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

  it("name what a close and a removal do", () => {
    expect(closeImportQuestion({ choices: 0, notKept: [] }, "Lead.")).toBeUndefined();
    expect(closeImportQuestion({ choices: 1, notKept: [] }, "Lead.")).toEqual({ title: "You have an import with 1 choice. Close this import?", lines: ["Lead."], stay: "Stay here", leave: "Yes, close this import" });
    expect(closeImportQuestion({ choices: 0, notKept: [], run: "complete" }, "Lead.")!.title).toBe("You have the result of an import. Close this import?");
    const files = closeImportQuestion({ choices: 0, notKept: [], run: "complete", ratingFiles: 2 }, "Lead.")!;
    expect(files.title).toBe("You have the result of an import and 2 rating files that you did not download. Close this import?");
    expect(files.lines).toHaveLength(2);
    expect(removeSubmissionQuestion({ form: false, answers: 0 })).toBeUndefined();
    expect(removeSubmissionQuestion({ form: true, answers: 1 })).toMatchObject({ title: "You have a quote form with 1 answer. Remove it?", leave: "Yes, remove the form" });
  });
});

// The follow-up of Task 24: a load over a result, and the form of an endorsement row.
describe("the words of a load and of a form", () => {
  it("asks before a load only when a result or rating files wait", () => {
    expect(loadImportQuestion({ choices: 4, notKept: [] })).toBeUndefined();
    expect(loadImportQuestion({ choices: 4, notKept: [], run: "complete" })).toMatchObject({ title: "You have the result of an import. Load a bundle?", leave: "Yes, load a bundle" });
    expect(loadImportQuestion({ choices: 0, notKept: [], run: "open" })!.title).toBe("You have the result of an import that is not complete. Load a bundle?");
    const files = loadImportQuestion({ choices: 0, notKept: [], run: "complete", ratingFiles: 2 })!;
    expect(files.title).toBe("You have the result of an import and 2 rating files that you did not download. Load a bundle?");
    expect(files.lines).toHaveLength(2);
    expect(files.lines[1]).toMatch(/A later batch of the same bundle keeps the files\./);
  });

  it("names what the open form of an endorsement holds", () => {
    expect(dropFormQuestion("edit")).toMatchObject({ title: "You have an edit that you did not apply. Remove it?", leave: "Yes, remove it" });
    expect(dropFormQuestion("leave").title).toBe("You have a reason that you did not use. Remove it?");
  });
});
