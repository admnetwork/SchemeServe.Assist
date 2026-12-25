import { cannotBuildText, NO_RULE_CONTROL_SHORT } from "../change/can-build";

// The help of Assist (slice 13 Task 22). read_help gives it to the chat. Each text says what is on the page now, with the names
// of the page between quote marks. src/ui/chat/help.test.ts checks each name and each view against the code of the page, and
// tools/assist.test.ts checks that each tool has a topic. The help text of a tool stays in the tool.
// The help cannot know the state of the page. So a text that is true in one state only names that state.

// what is for the list of the topics. person says what only the person can do. tools has the tools that belong to the topic, and views
// the views of useLoop.ts.
export type Help = Readonly<{ what: string; where: string; person?: string; tools: readonly string[]; views: readonly string[] }>;

const CONFIRM = "Only the person can press Confirm, and nothing is written before that. A session that cannot write has no Confirm.";
const WRITE_ONLY = "The button is there only in a session that can write.";

const TEXTS = {
  start: {
    what: "The first page of Assist, with cards for the work that can start.",
    where: 'The page shows the cards when nothing is open. "Start" at the top goes back to them. The cards "Change a scheme", "Copy a scheme between environments", and "Renew a policy" are off. For a change, use the chat. For a copy, use "Export" and "Import a bundle". For a renewal, use the submission panel.',
    tools: ["open_panel"],
    views: ["empty"],
  },
  scheme: {
    what: "Find a scheme, open it, and read its questions, endorsements, lookups, and ratings.",
    where: '"Open or find" at the top finds and opens a scheme. The name of the open scheme is at the top, with the buttons "Saved" and "Published" for its version.',
    tools: ["find_scheme", "open_scheme", "read_open_scheme", "read_question_set", "search_scheme", "read_endorsements", "read_lookups", "read_ratings", "read_checks"],
    views: [],
  },
  change: {
    what: "A change of the open scheme from words, as a proposal that the person checks.",
    where: 'The person writes the change in the chat, and a proposal opens in the page. Its part "Change" has the exact change and Confirm. Its part "Result" shows what happened. The history at the top has the proposals of this session.',
    person: `${CONFIRM} A proposal that adds an insurer opens, but Assist blocks its Confirm, because SchemeServe cannot do that for Assist yet.`,
    tools: ["propose_scheme_change"],
    views: ["proposal"],
  },
  publish: {
    what: "Publish puts the saved question set in use for new quotes.",
    where: 'Assist has no Publish button of its own. For a change of the question set, Publish is a step in the Confirm box of the proposal, in the part "Change". It runs after the save. The import of a bundle has a Publish step too.',
    person: "You cannot publish, and no tool does it. Only the person can publish, with a Confirm that includes the Publish step. If there is no change to propose, the person publishes the scheme in SchemeServe, outside Assist.",
    tools: [],
    views: [],
  },
  versions: {
    what: "The differences between two versions of the question set.",
    where: '"Compare versions" at the top, with a scheme open.',
    tools: ["compare_versions"],
    views: ["compare"],
  },
  rules: {
    what: "The rules of a scheme with filters, warnings, comparisons, and a test on a case. It writes nothing.",
    where: 'The card "Update rules" on the first page opens the rules view, and the chat can open it too. Its tabs are "Rules", "Warnings", and "Test on a case".',
    person: NO_RULE_CONTROL_SHORT,
    tools: ["read_rules", "show_rules", "show_rule", "show_warnings", "compare_insurers", "show_insurer_change", "compare_schemes", "test_rules"],
    views: ["rules"],
  },
  case: {
    what: "Find a case, read it, and propose a change of its status.",
    where: '"Open or find" at the top has the tabs "Cases of this scheme", "Client name", and "Case id" when a scheme is open. The case view has the status picker, and "Test the rules on this case".',
    person: `${CONFIRM} The chat reads a case only while the person has "Open case" on in the "Can see" panel below the message box.`,
    tools: ["read_case", "read_case_answers", "open_case", "list_cases", "search_clients", "propose_status_change"],
    views: ["case", "find"],
  },
  submission: {
    what: "A quote, an adjustment, or a renewal from a submission or from answers by hand.",
    where: '"Add a submission" at the top, with a scheme open. The person uses "Choose a file" or "Paste text" there.',
    person: `The person closes the open decisions and can press "Check now". ${CONFIRM}`,
    tools: ["read_submission", "read_submission_facts", "map_submission", "propose_quote"],
    views: ["ingest"],
  },
  export: {
    what: "The scheme as files, for a copy to another environment.",
    where: '"Export" at the top, with a scheme open.',
    person: 'The person presses "Read" and then "Download". Assist writes nothing to SchemeServe.',
    tools: [],
    views: ["export"],
  },
  import: {
    what: "A new scheme from the files of an export, or an addition to an existing scheme.",
    where: `"Import a bundle" at the top, with no scheme open. ${WRITE_ONLY}`,
    person: `The person chooses the files and checks how each item maps. ${CONFIRM}`,
    tools: [],
    views: ["import"],
  },
  build: {
    what: "A new question set from an Acturis workbook or a written specification.",
    where: 'The card "Build from a source" on the first page, with no scheme open. The card is there only in a session that can write.',
    person: `The person chooses the source and checks the set. Then the import panel opens. ${CONFIRM}`,
    tools: [],
    views: ["build"],
  },
  "load-endorsements": {
    what: "New endorsements from a file.",
    where: `"Load endorsements" at the top, with a scheme open. ${WRITE_ONLY}`,
    person: `The person chooses the file. ${CONFIRM}`,
    tools: [],
    views: ["endorsement-load"],
  },
  "answer-sets": {
    what: "Sets of made-up answers that give an outcome of the rules, for tests.",
    where: '"Make answer sets" at the top, with a scheme open.',
    tools: ["make_answer_sets"],
    views: ["synthetic"],
  },
  "personal-data": {
    what: "A search for personal data in a document.",
    where: '"Find personal data" at the top.',
    person: "The person starts the search. It sends the original text of the document to the model.",
    tools: [],
    views: ["personal"],
  },
  usage: {
    what: "The use and the cost of the model calls of Assist.",
    where: '"Usage" at the top. Only a person in the group AdmSuperUsers has this button.',
    tools: [],
    views: ["usage"],
  },
  chat: {
    what: "This chat, its report of a problem, and its session log.",
    where: 'Below the message box are the panel "Can see", the choice of real or hidden personal data, "Give feedback", and "Report a problem". The microphone button beside "Send" turns speech into text, if the browser and the server support it.',
    person: "Only the person can turn on a source, choose real or hidden data, or send a report.",
    tools: ["report_problem", "give_feedback", "read_session_log", "read_help"],
    views: [],
  },
  "not-in-assist": {
    what: "What Assist does not do.",
    where: "No page of Assist has these acts.",
    person: `Assist takes no payment. It cannot send an email for the person, but a change of a status can make SchemeServe send one. It cannot delete a scheme, a case, a rule, an endorsement, or a document. From words, it cannot change ${cannotBuildText()}.`,
    tools: [],
    views: [],
  },
} as const satisfies Readonly<Record<string, Help>>;

export type HelpTopic = keyof typeof TEXTS;
export const HELP: Readonly<Record<HelpTopic, Help>> = TEXTS;
export const HELP_TOPICS = Object.keys(HELP) as HelpTopic[];
