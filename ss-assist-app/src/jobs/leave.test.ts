import { describe, expect, it } from "vitest";
import { closeImportQuestion, leaveQuestion, removeSubmissionQuestion, type Exit, type InProgress } from "./leave";

// The question before a click drops work in progress (slice 19 Task 24).

const EXITS: readonly Exit[] = ["panel", "view", "version", "scheme", "page"];
const IMPORT = { choices: 4, notKept: [], kept: true } as const;

// One example of each work, with the first exit that drops it.
const WORK: [keyof InProgress, InProgress, Exit, string][] = [
  ["import", { import: IMPORT }, "panel", "an import with 4 choices"],
  ["exports", { exports: 1 }, "panel", "an export with 1 changed choice"],
  ["endorsementExport", { endorsementExport: true }, "panel", "an endorsement file that you did not download"],
  ["endorsementLoad", { endorsementLoad: 2 }, "panel", "an endorsement load with 2 changed endorsements"],
  ["answerForm", { answerForm: true }, "panel", "changed choices for answer sets"],
  ["submissionInput", { submissionInput: true }, "panel", "a text or a file that you did not submit"],
  ["cleanCopy", { cleanCopy: true }, "panel", "a clean copy that is not finished"],
  ["personal", { personal: true }, "panel", "a document in Sanitise data"],
  ["specification", { specification: true }, "panel", "a product specification that you did not download"],
  ["tables", { tables: true }, "panel", "export tables that you did not download"],
  ["build", { build: { sections: 3, changes: 0 } }, "view", "a build with 3 sections"],
  ["answerSets", { answerSets: 3 }, "version", "3 answer sets"],
  ["proposal", { proposal: 2 }, "version", "proposal 2 that you did not confirm"],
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
    expect(closeImportQuestion({ choices: 1, notKept: [] }, "Lead.")).toEqual({ title: "You have an import with 1 choice. Close it?", lines: ["Lead."], stay: "Stay here", leave: "Yes, close this import" });
    expect(closeImportQuestion({ choices: 0, notKept: [], run: "complete" }, "Lead.")!.title).toBe("You have the result of an import. Close it?");
    expect(removeSubmissionQuestion({ form: false, answers: 0 })).toBeUndefined();
    expect(removeSubmissionQuestion({ form: true, answers: 1 })).toMatchObject({ title: "You have a quote form with 1 answer. Remove it?", leave: "Yes, remove the form" });
  });
});
