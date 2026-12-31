import { cannotBuildText, NO_INSURER_ADD, NO_RULE_CONTROL_SHORT, SYSTEM_ID_RULES } from "../change/can-build";
import { CHECK_CASES } from "./tools/common";

// The help of Assist (slice 13 Task 22). read_help gives it to the chat. Each text says what is on the page now, with the names
// of the page between quote marks. src/ui/chat/help.test.ts checks each name and each view against the code of the page, and
// tools/assist.test.ts checks that each tool has a topic. The help text of a tool stays in the tool.
// The help cannot know the state of the page. So a text that is true in one state only names that state.
// No test finds a false condition. So the comment beside each condition names the file that proves it. Paths are from src/ui/.

// what is for the list of the topics. person says what only the person can do. tools has the tools that belong to the topic, and views
// the views of useLoop.ts.
export type Help = Readonly<{ what: string; where: string; person?: string; tools: readonly string[]; views: readonly string[] }>;

// Proposal.tsx, bundle/ImportPanel.tsx, and build/EndorsementLoad.tsx: readOnly.
const NO_CONFIRM = "A session that cannot write has no Confirm.";
const CONFIRM = `Only the person can press Confirm, and nothing is written before that. ${NO_CONFIRM}`;
// jobs/workspace/panel-openers.ts: import, build, and endorsementEntry.
const WRITE_ONLY = "The button is there only in a session that can write.";

const TEXTS = {
  start: {
    what: "The first page of Assist, with cards for the work that can start.",
    // LoopWorkspace.tsx: startShown. ingest/renewal-offer.ts: the conditions of a renewal.
    where: 'The page shows the cards when nothing is open. "Start" at the top goes back to them. The cards "Change a scheme", "Copy a scheme between environments", and "Renew a policy" are off. For a change, use the chat. For a copy, use "Export" and "Import a bundle". For a renewal, use the submission panel. A renewal needs an open On Cover case of a renewable scheme.',
    tools: ["open_panel"],
    views: ["empty"],
  },
  scheme: {
    what: "Find a scheme, open it, and read its questions, endorsements, lookups, and ratings.",
    where: '"Open or find" at the top finds and opens a scheme by its name or its id. It opens the published version, unless the person selects "Saved". The name of the open scheme is at the top, with the buttons "Saved" and "Published" for its version.',
    tools: ["find_scheme", "open_scheme", "read_open_scheme", "read_question_set", "search_scheme", "read_endorsements", "read_lookups", "read_ratings", "read_checks"],
    views: [],
  },
  change: {
    what: "A change of the open scheme from words, as a proposal that the person checks.",
    // domain/chat/tools/propose-scheme.ts: the Published version blocks a proposal. TopBar.tsx: the history.
    where: 'The person writes the change in the chat, with the Saved version open, and a proposal opens in the page. With the Published version open, the chat gives the button "Open the Saved version". Its part "Change" has the exact change and Confirm. Its part "Result" shows what happened. The history at the top has the proposals of this session.',
    person: [CONFIRM, NO_INSURER_ADD].filter(Boolean).join(" "),
    tools: ["propose_scheme_change"],
    views: ["proposal"],
  },
  publish: {
    what: "Publish puts the saved question set in use for new quotes.",
    // Proposal.tsx: the Publish step. bundle/ImportProposal.tsx: the Publish step of an import, which is off by default.
    where: 'Assist has no Publish button of its own. For a change of the question set, Publish is a step in the Confirm box of the proposal, in the part "Change". It runs after the save. The import of a bundle has a Publish step too.',
    person: "You cannot publish, and no tool does it. Only the person can publish, with a Confirm that includes the Publish step. A session that cannot write has no Confirm. If there is no change to propose, the person publishes the scheme in SchemeServe, outside Assist.",
    tools: [],
    views: [],
  },
  versions: {
    what: "The differences between two versions of the question set.",
    // jobs/workspace/panel-openers.ts: compare.
    where: '"Compare versions" at the top, with a scheme open.',
    tools: ["compare_versions"],
    views: ["compare"],
  },
  rules: {
    what: "The rules of a scheme with filters, warnings, comparisons, and a test on a case. It writes nothing.",
    // LoopWorkspace.tsx: EmptyProposal. parts/SourceRow.tsx: opensRules.
    where: 'The card "Update rules" on the first page opens the search for a scheme, and the rules view opens after the pick. For the open scheme, the "Rules" button of the rules source in Context opens the view. The chat can open it too. Its tabs are "Rules", "Warnings", and "Test on a case".',
    person: NO_RULE_CONTROL_SHORT,
    tools: ["read_rules", "show_rules", "show_rule", "show_warnings", "compare_insurers", "show_insurer_change", "compare_schemes", "test_rules"],
    views: ["rules"],
  },
  notes: {
    what: "The notes of the authors, which say why a scheme is as it is.",
    // notes/NoteMarks.tsx: SchemeNotes, NoteText, and NoteButton. LoopWorkspace.tsx: "Why this change?" after a save.
    where: 'With a scheme open, "Add a note" is at the scheme, and in an open rule. A page, a question, and an endorsement have a mark for a note. After a change of the question set is saved, "Why this change?" in the result opens the note of the changed item. Each administrator of the account can read the notes.',
    person: "Only the person saves a note, with Confirm in the note editor. The chat can open the editor with a draft. When the system id of a question changes, its note moves in the same Confirm. If a note cannot move, the person decides before the save. Assist cannot remove a note.",
    tools: ["read_notes", "draft_note"],
    views: [],
  },
  case: {
    what: "Find a case, read it, and propose a change of its status.",
    // find/FindDialog.tsx. case/FindCase.tsx: TABS. case/CaseContext.tsx: readOnly and onTestRules.
    where: '"Open or find" at the top finds a case by its case id, its case record id, a client name, or an agent name. A pick opens the case and its scheme. With a scheme open, "List the cases of this scheme" there shows its cases, with filters for the status, the type, and the date. The case view has the status picker in a session that can write. It has "Test the rules on this case", which works only while the scheme of the case is open.',
    person: `${CONFIRM} The chat reads a case only while the person has "Open case" on in the "Can see" panel below the message box.`,
    tools: ["read_case", "read_case_answers", "open_case", "list_cases", "find_case", "propose_status_change"],
    views: ["case", "find"],
  },
  submission: {
    what: "A quote, an adjustment, or a renewal from a submission or from answers by hand.",
    // jobs/workspace/panel-openers.ts: ingest. jobs/submission/useIngest.ts: due, held, and checkNow.
    where: '"Add a submission" at the top, with a scheme open. The person uses "Choose a file" or "Paste text" there.',
    person: `The person closes the open decisions. ${CHECK_CASES} Only the person can press Confirm, and no quote is written before that. ${NO_CONFIRM}`,
    tools: ["read_submission", "read_submission_facts", "map_submission", "propose_quote"],
    views: ["ingest"],
  },
  export: {
    what: "The scheme as files, for a copy to another environment.",
    // jobs/workspace/panel-openers.ts: export. bundle/ExportPanel.tsx: Read, then Download.
    where: '"Export" at the top, with a scheme open.',
    person: 'The person presses "Read" and then "Download". Assist writes nothing to SchemeServe.',
    tools: [],
    views: ["export"],
  },
  specification: {
    what: "One document of the facts of the scheme, with the notes of the authors and the gaps. It is for the people of the account, for one insurer, or for the build of a new scheme.",
    // jobs/workspace/panel-openers.ts: specification. scheme-doc/SpecificationPanel.tsx: SPEC_TEXT.
    where: '"Product specification" at the top, with a scheme open.',
    person: 'The person presses "Read the scheme", and then "Download Markdown" or "Download DOCX". Before the download, "Send the facts and write the summary" lets the model write what the product covers and who it is for, and pick a subject for each rule that refers or declines. The person can edit the sentences of the model. Assist writes nothing to SchemeServe, and it keeps no copy. The document for the people of the account has commercial data, such as rates, so it is not for an insurer or a broker. For an insurer, the person chooses "One insurer" and picks the insurer. That document leaves out what belongs to other insurers. The person answers "Include rating values?" and decides on each text that can show another insurer. For the build, the person chooses "The build of a new scheme in Assist". Those files have the questions only, for "Build from a source". The page lists what the build cannot take, and the person can copy or download that list.',
    tools: ["open_specification"],
    views: ["specification"],
  },
  tables: {
    what: "One Excel file with the tables of the scheme, to filter: the questions, the triggers, the rules and their parts, the endorsements, and the notes. It is for all insurers, or for one insurer.",
    // jobs/workspace/panel-openers.ts: tables. scheme-doc/TablesPanel.tsx: TABLES_TEXT. scheme-doc/SpecificationPanel.tsx: SPEC_TEXT.
    where: '"Export tables" at the top, with a scheme open.',
    person: 'The person presses "Read the scheme", picks the sheets, and presses "Download Excel file". The sheet "About" has the counts, the gaps, and the time of the read. The person chooses "All insurers" or "One insurer". The file for all insurers has commercial data, so it is not for an insurer or a broker. For one insurer, the person answers "Include rating values?" and decides on each text that can show another insurer. That file leaves out what belongs to other insurers. No model reads the scheme for the tables. Assist writes nothing to SchemeServe, and it keeps no copy.',
    tools: ["open_export_tables"],
    views: ["tables"],
  },
  import: {
    what: "A new scheme from the files of an export, or an addition to an existing scheme.",
    // bundle/ImportPanel.tsx: IMPORT_TEXT. build/HandOverStep.tsx: importNote.
    where: `"Import a bundle" at the top, with no scheme open. ${WRITE_ONLY}`,
    person: `The person loads the bundle, maps it, and reviews it. ${CONFIRM}`,
    tools: [],
    views: ["import"],
  },
  build: {
    what: "A new scheme with the questions and the lookups of an Acturis workbook or a written specification.",
    // jobs/workspace/panel-openers.ts: build. build/HandOverStep.tsx: STEP_TEXT.
    where: 'The card "Build from a source" on the first page, with no scheme open. The card is there only in a session that can write.',
    person: `The person chooses the source. "Import as a new scheme" then opens the import panel with the result. ${CONFIRM}`,
    tools: [],
    views: ["build"],
  },
  "load-endorsements": {
    what: "New endorsements from a file.",
    // build/EndorsementLoad.tsx: endorsementLoadEntry and its own Confirm.
    where: `"Load endorsements" at the top, with a scheme open. ${WRITE_ONLY}`,
    person: `The person chooses the file. ${CONFIRM}`,
    tools: [],
    views: ["endorsement-load"],
  },
  "answer-sets": {
    what: "Sets of made-up answers that give an outcome of the rules, for tests.",
    // jobs/workspace/panel-openers.ts: synthetic. The result part of the panel in synthetic/: the button, the copy, and live.
    where: '"Make answer sets" at the top, with a scheme open.',
    person: 'Only the person can press the button that sends the sets to SchemeServe. Its name has "Check" and the number of the sets. SchemeServe keeps a copy of each check. Assist does not check these sets on live.',
    tools: ["make_answer_sets"],
    views: ["synthetic"],
  },
  "personal-data": {
    what: "A search for personal data in a document.",
    where: '"Sanitise data" at the top.',
    // privacy/FindPersonal.tsx: the button "Send the original text and find".
    person: "The person starts the search. It sends the original text of the document to the model.",
    tools: [],
    views: ["personal"],
  },
  usage: {
    what: "The cost of the model calls of Assist.",
    // LoopWorkspace.tsx: onUsage.
    where: '"Usage" at the top. Only a person in the group AdmSuperUsers has this button.',
    tools: [],
    views: ["usage"],
  },
  chat: {
    what: "This chat, its report of a problem, and its session log.",
    // voice/Microphone.tsx: supported. chat/ReportPanel.tsx: Copy and Download only.
    where: 'Below the message box are the panel "Can see", the choice of real or hidden personal data, "Give feedback", and "Report a problem". The microphone button beside "Send" turns speech into text, if the browser supports it.',
    person: "Only the person can turn on a source, or choose real or hidden data. Only the person can copy or download a report. Assist sends it to nobody.",
    tools: ["report_problem", "give_feedback", "read_session_log", "read_help"],
    views: [],
  },
  "not-in-assist": {
    what: "What Assist does not do.",
    where: "No page of Assist takes a payment, sends an email, or deletes one of the records below.",
    // jobs/email-warning.ts: EMAIL_OPERATIONS. Proposal.tsx: LANDS_ON. build/EndorsementLoad.tsx and bundle/ImportPanel.tsx: what they create.
    person: `Assist takes no payment. It cannot send an email for the person, but a change of a status, a quote, an adjustment, or a renewal can make SchemeServe send one. It cannot delete a scheme, a case, a rule, an endorsement, or a document. From words, it cannot build ${cannotBuildText()}. But "Load endorsements" adds endorsements from a file, and "Import a bundle" adds the items of a bundle. A change of a system id also updates the ratings, endorsements, and email templates that use it. ${SYSTEM_ID_RULES}`,
    tools: [],
    views: [],
  },
} as const satisfies Readonly<Record<string, Help>>;

export type HelpTopic = keyof typeof TEXTS;
export const HELP: Readonly<Record<HelpTopic, Help>> = TEXTS;
export const HELP_TOPICS = Object.keys(HELP) as HelpTopic[];
