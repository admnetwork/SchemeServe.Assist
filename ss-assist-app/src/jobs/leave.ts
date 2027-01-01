import { plural } from "./text";

// The question before a click drops work in progress (slice 19 Task 24). Assist asks only when the work takes more than a few
// seconds to do again, or when the person typed it (Nic, 2026-12-30). A UI gives the work that it holds now and what the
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
  // The rating files of the last run that the person did not download. Only this page has them.
  ratingFiles?: number;
  // What the proposal in view shows and the person did not download: the result of the run, and the count of rating files.
  shown?: Readonly<{ result: boolean; ratingFiles: number }>;
  // The rating files of ratingFiles that no load named yet. They can be out of view.
  notAskedFiles?: number;
  // Assist refused the last run before its first step, so it has no result.
  isRefused?: boolean;
}>;

// What the page holds that the person did not finish. An entry is absent when there is no such work.
export type InProgress = Readonly<{
  // kept is true when browser storage has the choices.
  import?: ImportWork & Readonly<{ kept: boolean }>;
  // sections: the sections of a specification build. changes: the changes to the defaults of a workbook build. running: a step
  // of the build, or the read of its source, runs now. reading: that step is the read of the pages of a document.
  // plan: the page plan is complete, and no section is built from it.
  build?: Readonly<{ sections: number; changes: number; plan?: boolean; running?: boolean; reading?: boolean }>;
  // The review of the rules of a specification build has results, or Assist reads the rules now (running). decisions counts the
  // decisions of the person, and drafts the wordings that the person typed and did not use. questions counts the
  // questions that the person typed and did not add.
  rules?: Readonly<{ decisions: number; drafts?: number; questions?: number; running?: boolean }>;
  // The changes to the rating of a build. The rating stays open with the build.
  ratingEdits?: number;
  // The changes of the person to the documents of a build.
  documents?: number;
  // A read, or a choice of the insurer, in the endorsement file part of the export.
  endorsementExport?: boolean;
  // The changed endorsements of a loaded file.
  endorsementLoad?: number;
  // The write of a loaded file runs now, or its result shows.
  endorsementRun?: "running" | "ended";
  // The form for answer sets has answers that the person typed and did not use.
  answerForm?: boolean;
  answerSets?: number;
  // A text that the person typed or pasted, and did not use.
  submissionInput?: boolean;
  cleanCopy?: boolean;
  submission?: SubmissionWork;
  personal?: boolean;
  // The rating files of an export that the person edited in the file viewer.
  ratingFileEdits?: number;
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

// form is true for a quote form with no submission. isEdited: the person edited the text in the file viewer.
export type SubmissionWork = Readonly<{ form: boolean; answers: number; isEdited?: boolean }>;

export type LeaveQuestion = Readonly<{
  title: string;
  // What goes, and how to get it back. One line for each work.
  lines: readonly string[];
  stay: string;
  leave: string;
}>;

const STAY = "Stay here";

const listOf = (items: readonly string[]): string => new Intl.ListFormat("en-GB").format(items);

// many: the name is of more than one item.
type Item = { name: string; line: string; many?: boolean };

export const IMPORT_RUN_GOES = "The run summary and the result download go.";

const hasResult = ({ run, isRefused }: ImportWork): boolean => run !== undefined && !isRefused;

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
  return { name: importName(work), line: [...lines, ...(hasResult(work) ? [IMPORT_RUN_GOES] : [])].join(" ") };
}

const ratingFilesItem = (count: number): Item => ({
  name: `${plural(count, "rating file", "rating files")} that you did not download`,
  line: "This page has the only copy of the files. To keep them, download the rating files from the result of the import.",
  many: count > 1,
});

const proposalItem = (number: number, exit: Exit): Item => ({
  name: `proposal ${number} that you did not confirm`,
  line: exit === "page" ? "The proposal goes." : "The proposal stays in History, but you cannot confirm it after this.",
});

function buildItem({ sections, changes, plan, running, reading }: NonNullable<InProgress["build"]>): Item | undefined {
  if (sections + changes === 0 && reading) return { name: "a document that Assist reads now", line: "The read stops, and the pages that Assist read go." };
  if (sections + changes === 0 && running) return { name: "a build that runs now", line: "The build stops, and its plan and its sections go." };
  if (sections + changes === 0) return plan ? { name: "a page plan that you did not build", line: "The plan goes. To get a plan again, the model must make a new one, and that can take 2 minutes or more." } : undefined;
  if (sections === 0) {
    return { name: `a build with ${plural(changes, "change", "changes")}`, line: "The build and your changes go. To keep the build, finish its import, or download its bundle." };
  }
  return {
    name: `a build with ${plural(sections, "section", "sections")}`,
    // True before an import, after a part of one, and for a build with a problem.
    line: "This page holds the only whole copy of this build. The plan and each built section go, and Assist cannot get them back. To keep the build, finish its import, or download its bundle. Assist gives the bundle only when no problem blocks the import.",
  };
}

function rulesItem({ decisions, drafts = 0, questions = 0, running }: NonNullable<InProgress["rules"]>): Item {
  const line = `${running ? "The reading stops. " : ""}The rules that Assist read and your decisions go. Assist keeps no copy. To keep the rules that are ready to build, finish the import of the build, or download its bundle. A bundle with no rules does not keep them.${drafts > 0 ? " To keep a wording that you typed, use it first. No bundle has a wording that you did not use." : ""}${questions > 0 ? " To keep a question that you typed, add it first. No bundle has a question that you did not add." : ""}`;
  if (running && decisions + drafts + questions === 0) return { name: "rules that Assist reads now", line, many: true };
  const parts = [...(decisions > 0 ? [plural(decisions, "decision", "decisions")] : []), ...(drafts > 0 ? [`${plural(drafts, "wording", "wordings")} that you did not use`] : []), ...(questions > 0 ? [`${plural(questions, "question", "questions")} that you did not add`] : [])];
  return { name: `a review of the rules${parts.length > 0 ? ` with ${listOf(parts)}` : ""}`, line };
}

const submissionName = ({ form, answers, isEdited }: SubmissionWork): string => {
  const parts = [...(isEdited ? ["your edits"] : []), ...(answers > 0 ? [plural(answers, "answer", "answers")] : [])];
  return `${form ? "a quote form" : "a submission"}${parts.length > 0 ? ` with ${listOf(parts)}` : ""}`;
};

const submissionItem = (work: SubmissionWork): Item => {
  const parts = [work.form ? "The form" : "The submission", ...(work.isEdited ? ["your edits"] : []), ...(work.isEdited && work.answers === 0 ? [] : ["your answers"])];
  // listOf puts no comma before "and".
  const names = parts.length > 2 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]!}` : listOf(parts);
  return { name: submissionName(work), line: `${names} go. Assist keeps no copy.` };
};

const NOTE_ITEM: Item = { name: "a note that you did not save", line: "The text of the note goes." };
const NOTES_FILE_ITEM: Item = { name: "a file of notes that you did not download", line: "The file can have the only copy of a lost note. It goes." };

// Each kind of work, with the first exit that drops it, in the order of the words.
function itemsOf(work: InProgress, exit: Exit): readonly { from: Exit; item: Item | false | undefined }[] {
  const { submission } = work;
  return [
    { from: "page", item: work.write && { name: "a write that runs now", line: "The steps that did not start do not run, and you do not see the result." } },
    { from: "panel", item: work.import && work.import.run !== "complete" && (work.import.choices > 0 || work.import.run === "open") && importItem(work.import) },
    { from: "panel", item: (work.import?.ratingFiles ?? 0) > 0 && ratingFilesItem(work.import!.ratingFiles!) },
    { from: "view", item: work.build && buildItem(work.build) },
    {
      from: "view",
      item: work.rules && rulesItem(work.rules),
    },
    { from: "view", item: (work.ratingEdits ?? 0) > 0 && { name: `a rating with ${plural(work.ratingEdits!, "change", "changes")}`, line: "Your changes to the rating go. Assist does not keep them." } },
    { from: "view", item: work.documents !== undefined && work.documents > 0 && { name: `${plural(work.documents, "change", "changes")} to the documents`, line: "The texts and the choices for the documents go.", many: work.documents > 1 } },
    { from: "panel", item: work.endorsementExport && { name: "an endorsement file that you did not download", line: "The read of the endorsements and your choice of the insurer go." } },
    { from: "panel", item: work.endorsementLoad !== undefined && work.endorsementLoad > 0 && { name: `an endorsement load with ${plural(work.endorsementLoad, "changed endorsement", "changed endorsements")}`, line: "The file closes, and your changes go." } },
    // A sign-out names the write itself.
    { from: "panel", item: work.endorsementRun === "running" && !(exit === "page" && work.write) && { name: "an endorsement load that runs now", line: "The load goes on, but you do not see its result." } },
    { from: "panel", item: work.endorsementRun === "ended" && { name: "the result of an endorsement load", line: "The result goes. SchemeServe keeps each endorsement that the load created. To see them, load the same file again." } },
    { from: "panel", item: work.answerForm && { name: "typed answers that you did not use", line: "The answers that you typed go.", many: true } },
    { from: "panel", item: work.submissionInput && { name: "a text that you did not submit", line: "The text goes." } },
    { from: "panel", item: work.cleanCopy && { name: "a clean copy that is not finished", line: "The list of personal data and your changes to it go." } },
    { from: "panel", item: work.personal && { name: "a document in Sanitise data", line: "The document, the list of its personal data, and your changes go." } },
    {
      from: "panel",
      item: work.ratingFileEdits !== undefined && work.ratingFileEdits > 0 && {
        name: `${plural(work.ratingFileEdits, "rating file", "rating files")} that you edited`,
        line: "Your edits go. Your own file does not have them. To keep them, open the file with View, and download it.",
        many: work.ratingFileEdits > 1,
      },
    },
    { from: "panel", item: work.specification && { name: "a product specification that you did not download", line: "The read or the document goes. To get it back, read the scheme again." } },
    { from: "panel", item: work.tables && { name: "export tables that you did not download", line: "The read or the tables go. To get them back, read the scheme again." } },
    { from: "version", item: work.answerSets !== undefined && work.answerSets > 0 && { name: plural(work.answerSets, "answer set", "answer sets"), line: "The answer sets, their documents, and their check results go.", many: work.answerSets > 1 } },
    { from: "version", item: work.proposal !== undefined && proposalItem(work.proposal, exit) },
    { from: "scheme", item: submission && !(submission.form && submission.answers === 0) && submissionItem(submission) },
    { from: "page", item: work.note && (work.note === "saving" ? { name: "a note that Assist saves now", line: "You do not see the result of the save." } : NOTE_ITEM) },
    { from: "page", item: work.notesFile && NOTES_FILE_ITEM },
    { from: "page", item: work.message && { name: "a message that you did not send", line: "The text of the message goes." } },
    { from: "page", item: work.report && { name: "words in a feedback or a problem report", line: "The words go." } },
  ];
}

const EXITS: readonly Exit[] = ["panel", "view", "version", "scheme", "page"];

const lostItems = (exit: Exit, work: InProgress): readonly Item[] => itemsOf(work, exit).flatMap(({ from, item }) => (item && EXITS.indexOf(from) <= EXITS.indexOf(exit) ? [item] : []));
const themOf = (items: readonly Item[]): string => (items.length > 1 || items[0]?.many ? "them" : "it");

// The question before a click that leaves the work, or undefined when the click loses nothing.
export function leaveQuestion(exit: Exit, work: InProgress): LeaveQuestion | undefined {
  const items = lostItems(exit, work);
  if (items.length === 0) return undefined;
  const them = themOf(items);
  return {
    title: `You have ${listOf(items.map(({ name }) => name))}. ${exit === "page" ? "Sign out?" : `Leave ${them}?`}`,
    lines: items.map(({ line }) => line),
    stay: STAY,
    leave: exit === "page" ? "Yes, sign out" : `Yes, leave ${them}`,
  };
}

// The question before a click inside a panel that replaces its work, such as a new file, or that removes it. work holds only the
// work that the click drops.
export function dropQuestion(verb: "replace" | "remove", work: InProgress): LeaveQuestion | undefined {
  const items = lostItems("scheme", work);
  return items.length === 0 ? undefined : dropOf(verb, items);
}

// The question before another reference scheme, or none, starts a specification build again.
export function referenceQuestion(verb: "change" | "remove", work: InProgress): LeaveQuestion | undefined {
  const items = lostItems("scheme", work);
  if (items.length === 0) return undefined;
  return {
    title: `You have ${listOf(items.map(({ name }) => name))}. ${verb === "change" ? "Change" : "Remove"} the reference scheme?`,
    lines: items.map(({ line }) => line),
    stay: STAY,
    leave: `Yes, ${verb} the reference scheme`,
  };
}

function dropOf(verb: "replace" | "remove", items: readonly Item[]): LeaveQuestion {
  const them = themOf(items);
  return {
    title: `You have ${listOf(items.map(({ name }) => name))}. ${verb === "replace" ? "Replace" : "Remove"} ${them}?`,
    lines: items.map(({ line }) => line),
    stay: STAY,
    leave: `Yes, ${verb} ${them}`,
  };
}

// A row of an endorsement load shows one form at a time. The question before a click that opens the other form, when the open
// form has typed text.
export function dropFormQuestion(form: "edit" | "leave"): LeaveQuestion {
  return dropOf("remove", [
    form === "edit"
      ? { name: "an edit that you did not apply", line: "The form closes, and your edit goes. To keep it, press Apply." }
      : { name: "a reason that you did not use", line: "The form closes, and the reason goes. To use it, press Leave out this row." },
  ]);
}

// The question before the review of the rules removes the wording that the person gave for an endorsement.
export const removeWordingQuestion = (): LeaveQuestion => dropOf("remove", [{ name: "a wording that you gave", line: "The wording goes, and Assist keeps no copy. Each rule of this endorsement then asks for a wording again." }]);

// The rates are read again, because the person took out a question that they name. count: the changes and the texts in open cells.
export const readRatesAgainQuestion = (count: number): LeaveQuestion | undefined =>
  count === 0
    ? undefined
    : {
        title: `You have ${plural(count, "change", "changes")} to the rating. Read these rates again?`,
        lines: ["A change to a rate that Assist reads again can go, and so can a text that you typed and did not use. Assist does not keep them."],
        stay: STAY,
        leave: "Yes, read them again",
      };

// "Read again" of the product specification and of the export tables. A new read starts with no summary and no choice for an insurer.
// summary: there is an answer of the model, or the run goes now. decisions: the person made a choice for one insurer.
export function readSchemeAgainQuestion({ summary, decisions = false }: Readonly<{ summary?: Readonly<{ edits: number; running: boolean }>; decisions?: boolean }>): LeaveQuestion | undefined {
  if (summary === undefined && !decisions) return undefined;
  const edits = summary === undefined || summary.edits === 0 ? undefined : plural(summary.edits, "edit", "edits");
  const names = [...(summary ? [`a summary${edits ? ` with ${edits}` : ""}`] : []), ...(decisions ? ["decisions for one insurer"] : [])];
  return {
    title: `You have ${listOf(names)}. Read the scheme again?`,
    lines: [
      ...(summary?.running ? ["The summary runs now. A new read stops it and drops the answers that came."] : []),
      ...(edits ? [`A new read drops the summary and your ${edits}. To keep them, download the document first.`] : []),
      ...(summary && !summary.running && !edits ? ["A new read drops the summary. To keep it, download the document first."] : []),
      ...(decisions ? ["A new read drops your answers and decisions for this insurer, and the notes that you picked."] : []),
    ],
    stay: STAY,
    leave: "Yes, read the scheme again",
  };
}

// A person leaves out a part of a rating while one of its cells has a text that the rating did not take.
export const leaveOutQuestion = (label: string): LeaveQuestion => ({
  title: `You have a value that the rating does not have yet. Leave out ${label}?`,
  lines: [`${label} goes from the rating, and the text in its open cell goes. You can put ${label} back, but not the text.`],
  stay: STAY,
  leave: "Yes, leave it out",
});

// The list "All questions" of a submission has one open question. The question before a click that closes it, when the person
// typed an answer and did not save it.
export const dropAnswerQuestion = (): LeaveQuestion => dropOf("remove", [{ name: "an answer that you did not save", line: "The question closes, and the text that you typed goes. To keep it, press Save." }]);

// The file viewer (slice 19 Task 26). canUse: the viewer has the button "Use edits".
export const closeEditsQuestion = (canUse: boolean): LeaveQuestion => ({
  title: "You have edits in this file. Close it and leave them?",
  lines: [`The edits are only in the viewer, and they go. To keep them, ${canUse ? "press Use edits, or download the file" : "download the file"}.`],
  stay: STAY,
  leave: "Yes, leave them",
});

// The count of the rating files that the question of a load names.
export const loadNamesFiles = ({ shown, notAskedFiles = 0 }: Pick<ImportWork, "shown" | "notAskedFiles">): number => shown?.ratingFiles || notAskedFiles;

// A load of a bundle over a result or rating files that the person did not download, or over choices that browser storage
// refused. Rating files that do not show have a question too, one time. The load does not know the new bundle yet, so the words name both cases.
export function loadImportQuestion({ run, choices, notKept, shown, notAskedFiles, kept }: NonNullable<InProgress["import"]>): LeaveQuestion | undefined {
  const held = loadNamesFiles({ shown, notAskedFiles });
  const files = held > 0 ? ratingFilesItem(held) : undefined;
  // The choices of notKept never go to browser storage, and they take a few seconds.
  const refused = kept || run === "complete" ? 0 : choices - notKept.length;
  const items: Item[] = [
    ...(refused > 0 ? [{ name: importName({ choices: refused, notKept }), line: "This browser did not keep your choices, so they go." }] : []),
    ...(shown?.result ? [{ name: run === "complete" ? "the result of an import" : "the result of an import that is not complete", line: "The result closes. To keep it, download the result first." }] : []),
    ...(files ? [{ name: files.name, line: `${files.line} A later batch of the same bundle keeps the files. Another bundle does not.` }] : []),
  ];
  if (items.length === 0) return undefined;
  return { title: `You have ${listOf(items.map(({ name }) => name))}. Load a bundle?`, lines: items.map(({ line }) => line), stay: STAY, leave: "Yes, load a bundle" };
}

// "Close this import". It also removes the choices that browser storage keeps. lead says so.
export function closeImportQuestion(work: ImportWork, lead: string): LeaveQuestion | undefined {
  if (work.choices === 0 && work.run === undefined) return undefined;
  const files = work.ratingFiles ? [ratingFilesItem(work.ratingFiles)] : [];
  const names = [importName(work), ...files.map(({ name }) => name)];
  return { title: `You have ${listOf(names)}. Close this import?`, lines: [hasResult(work) ? `${lead} ${IMPORT_RUN_GOES}` : lead, ...files.map(({ line }) => line)], stay: STAY, leave: "Yes, close this import" };
}

// "Remove the submission" and "Remove the form". The click asks for the removal, so only answers and edits of the person need a question.
export function removeSubmissionQuestion(work: SubmissionWork): LeaveQuestion | undefined {
  if (work.answers === 0 && !work.isEdited) return undefined;
  const { name, line } = submissionItem(work);
  return { title: `You have ${name}. Remove it?`, lines: [line], stay: STAY, leave: `Yes, remove the ${work.form ? "form" : "submission"}` };
}

// "New conversation" of the chat. isReplying: a reply comes in now.
export const newConversationQuestion = (isReplying: boolean): LeaveQuestion => ({
  title: "You have a conversation with Assist. Start a new conversation?",
  lines: [`${isReplying ? "The reply that runs now stops. " : ""}The messages of the chat go, and Assist keeps no copy. The proposals of this session stay.`],
  stay: STAY,
  leave: "Yes, start a new conversation",
});

// "Throw away" of the microphone. part is the number of a part that failed. Without it, the question is about the whole recording.
export const dropRecordingQuestion = (part?: number): LeaveQuestion => ({
  title: `You have speech ${part === undefined ? "" : `in part ${part} `}that has no text yet. Throw it away?`,
  lines: ["The speech goes, and Assist keeps no copy. The text in the box stays."],
  stay: STAY,
  leave: "Yes, throw it away",
});

// "Close" of the note editor, and each control that opens another note. hasFile: the editor has a file that the person did not download.
export function closeNoteQuestion({ hasText, hasFile }: Readonly<{ hasText: boolean; hasFile: boolean }>): LeaveQuestion {
  const items = [...(hasText || !hasFile ? [NOTE_ITEM] : []), ...(hasFile ? [NOTES_FILE_ITEM] : [])];
  const them = themOf(items);
  return { title: `You have ${listOf(items.map(({ name }) => name))}. Leave ${them}?`, lines: items.map(({ line }) => line), stay: STAY, leave: `Yes, leave ${them}` };
}

// "Throw away the file" of a file of notes that the person did not download.
export const closeNotesFileQuestion = (): LeaveQuestion => ({ title: `You have ${NOTES_FILE_ITEM.name}. Throw it away?`, lines: [NOTES_FILE_ITEM.line], stay: STAY, leave: "Yes, throw it away" });
