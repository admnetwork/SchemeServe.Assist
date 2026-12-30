import { plural } from "./text";

// The question before a click drops work in progress (slice 19 Task 24). A UI gives the work that it holds now and what the
// click closes. This module says if the click loses something, and gives the words. A UI shows them in its own box.
// The words hold counts and proposal numbers only, never a name or a value of a client.

// What the click closes. Each one also closes what the one before it closes.
// - panel: the open panel. A build stays open behind the import.
// - view: also a build.
// - version: the same scheme opens again, or its other version opens.
// - scheme: another scheme opens, or no scheme stays open.
// - page: the person signs out.
export type Exit = "panel" | "view" | "version" | "scheme" | "page";

export type ImportWork = Readonly<{
  // The mapping choices, the edits of the proposal, and the choices of the panel.
  choices: number;
  // The choices that browser storage never keeps, in words.
  notKept: readonly string[];
  // complete: each step and each batch is done. open: a run ended before that.
  run?: "complete" | "open";
}>;

// What the page holds that the person did not finish. An entry is absent when there is no such work.
export type InProgress = Readonly<{
  // kept is true when browser storage has the choices.
  import?: ImportWork & Readonly<{ kept: boolean }>;
  // sections: the sections of a specification build. changes: the changes to the defaults of a workbook build.
  build?: Readonly<{ sections: number; changes: number }>;
  // The changed choices of the export panel.
  exports?: number;
  // A read, or a choice of the insurer, in the endorsement file part of the export.
  endorsementExport?: boolean;
  // The changed endorsements of a loaded file.
  endorsementLoad?: number;
  // The form for answer sets has choices that the person did not use.
  answerForm?: boolean;
  answerSets?: number;
  // A pasted text, or a file that the page reads.
  submissionInput?: boolean;
  cleanCopy?: boolean;
  submission?: SubmissionWork;
  personal?: boolean;
  specification?: boolean;
  tables?: boolean;
  // The number of the proposal that waits for Confirm.
  proposal?: number;
  note?: "text" | "saving";
  notesFile?: boolean;
  // The text of the message box.
  message?: boolean;
  // Words in "Give feedback" or "Report a problem".
  report?: boolean;
  // A write to SchemeServe runs now.
  write?: boolean;
}>;

// form is true for a quote form with no submission.
export type SubmissionWork = Readonly<{ form: boolean; answers: number }>;

export type LeaveQuestion = Readonly<{
  title: string;
  // What goes, and how to get it back. One line for each work.
  lines: readonly string[];
  stay: string;
  leave: string;
}>;

const STAY = "Stay here";

const listOf = (items: readonly string[]): string => new Intl.ListFormat("en-GB").format(items);

type Item = { name: string; line: string };

export const IMPORT_RUN_GOES = "The run summary and the result download go.";

const importName = ({ choices, run }: ImportWork): string =>
  choices > 0 ? `an import with ${plural(choices, "choice", "choices")}` : run === "complete" ? "the result of an import" : "an import that is not complete";

function importItem(work: NonNullable<InProgress["import"]>): Item {
  const lines = work.kept
    ? [
        "The bundle closes. This browser keeps your mapping choices and your changes to the proposal. To continue, load the same bundle and map it again.",
        ...(work.notKept.length > 0 ? [`Assist does not keep ${listOf(work.notKept)}.`] : []),
      ]
    : work.choices > 0
      ? ["The bundle closes, and your choices go."]
      : ["The bundle closes."];
  return { name: importName(work), line: [...lines, ...(work.run ? [IMPORT_RUN_GOES] : [])].join(" ") };
}

function buildItem({ sections, changes }: NonNullable<InProgress["build"]>): Item {
  if (sections === 0) {
    return { name: `a build with ${plural(changes, "change", "changes")}`, line: "The build and your changes go. To keep the build, finish its import, or download its bundle." };
  }
  return {
    name: `a build with ${plural(sections, "section", "sections")}`,
    // True before an import, after a part of one, and for a build with a problem.
    line: "This page holds the only whole copy of this build. The plan and each built section go, and Assist cannot get them back. To keep the build, finish its import, or download its bundle. Assist gives the bundle only when no problem blocks the import.",
  };
}

const submissionName = ({ form, answers }: SubmissionWork): string => `${form ? "a quote form" : "a submission"}${answers > 0 ? ` with ${plural(answers, "answer", "answers")}` : ""}`;

const submissionItem = (work: SubmissionWork): Item => ({ name: submissionName(work), line: `${work.form ? "The form" : "The submission"} and your answers go. Assist keeps no copy.` });

// Each kind of work, with the first exit that drops it, in the order of the words.
function itemsOf(work: InProgress, exit: Exit): readonly { from: Exit; item: Item | false | undefined }[] {
  const { submission } = work;
  return [
    { from: "page", item: work.write && { name: "a write that runs now", line: "The steps that did not start do not run, and you do not see the result." } },
    { from: "panel", item: work.import && work.import.run !== "complete" && (work.import.choices > 0 || work.import.run === "open") && importItem(work.import) },
    { from: "view", item: work.build && work.build.sections + work.build.changes > 0 && buildItem(work.build) },
    { from: "panel", item: work.exports !== undefined && work.exports > 0 && { name: `an export with ${plural(work.exports, "changed choice", "changed choices")}`, line: "The choices go back to their first values." } },
    { from: "panel", item: work.endorsementExport && { name: "an endorsement file that you did not download", line: "The read of the endorsements and your choice of the insurer go." } },
    { from: "panel", item: work.endorsementLoad !== undefined && work.endorsementLoad > 0 && { name: `an endorsement load with ${plural(work.endorsementLoad, "changed endorsement", "changed endorsements")}`, line: "The file closes, and your changes go." } },
    { from: "panel", item: work.answerForm && { name: "changed choices for answer sets", line: "The choices that you did not use go." } },
    { from: "panel", item: work.submissionInput && { name: "a text or a file that you did not submit", line: "The text or the file goes." } },
    { from: "panel", item: work.cleanCopy && { name: "a clean copy that is not finished", line: "The list of personal data and your changes to it go." } },
    { from: "panel", item: work.personal && { name: "a document in Sanitise data", line: "The document, the list of its personal data, and your changes go." } },
    { from: "panel", item: work.specification && { name: "a product specification that you did not download", line: "The read or the document goes. To get it back, read the scheme again." } },
    { from: "panel", item: work.tables && { name: "export tables that you did not download", line: "The read or the tables go. To get them back, read the scheme again." } },
    { from: "version", item: work.answerSets !== undefined && work.answerSets > 0 && { name: plural(work.answerSets, "answer set", "answer sets"), line: "The answer sets, their documents, and their check results go." } },
    {
      from: "version",
      item: work.proposal !== undefined && {
        name: `proposal ${work.proposal} that you did not confirm`,
        line: exit === "page" ? "The proposal goes." : "The proposal stays in History, but you cannot confirm it after this.",
      },
    },
    { from: "scheme", item: submission && !(submission.form && submission.answers === 0) && submissionItem(submission) },
    {
      from: "page",
      item: work.note && (work.note === "saving" ? { name: "a note that Assist saves now", line: "You do not see the result of the save." } : { name: "a note that you did not save", line: "The text of the note goes." }),
    },
    { from: "page", item: work.notesFile && { name: "a file of notes that you did not download", line: "The file can have the only copy of a lost note. It goes." } },
    { from: "page", item: work.message && { name: "a message that you did not send", line: "The text of the message goes." } },
    { from: "page", item: work.report && { name: "words in a feedback or a problem report", line: "The words go." } },
  ];
}

const EXITS: readonly Exit[] = ["panel", "view", "version", "scheme", "page"];

// The question before a click that leaves the work, or undefined when the click loses nothing.
export function leaveQuestion(exit: Exit, work: InProgress): LeaveQuestion | undefined {
  const items = itemsOf(work, exit).flatMap(({ from, item }) => (item && EXITS.indexOf(from) <= EXITS.indexOf(exit) ? [item] : []));
  if (items.length === 0) return undefined;
  const them = items.length > 1 ? "them" : "it";
  return {
    title: `You have ${listOf(items.map(({ name }) => name))}. ${exit === "page" ? "Sign out?" : `Leave ${them}?`}`,
    lines: items.map(({ line }) => line),
    stay: STAY,
    leave: exit === "page" ? "Yes, sign out" : `Yes, leave ${them}`,
  };
}

// "Close this import". It also removes the choices that browser storage keeps. lead says so.
export function closeImportQuestion(work: ImportWork, lead: string): LeaveQuestion | undefined {
  if (work.choices === 0 && work.run === undefined) return undefined;
  return { title: `You have ${importName(work)}. Close it?`, lines: [work.run ? `${lead} ${IMPORT_RUN_GOES}` : lead], stay: STAY, leave: "Yes, close this import" };
}

// "Remove the submission" and "Remove the form". The click asks for the removal, so only answers of the person need a question.
export function removeSubmissionQuestion(work: SubmissionWork): LeaveQuestion | undefined {
  if (work.answers === 0) return undefined;
  const { name, line } = submissionItem(work);
  return { title: `You have ${name}. Remove it?`, lines: [line], stay: STAY, leave: `Yes, remove the ${work.form ? "form" : "submission"}` };
}
