import { PUBLISHED_OPEN } from "../../domain/chat/tools/propose-scheme";
import { OpenSavedButton } from "../OpenSavedButton";
import { useId, useState } from "react";
import type { ToolPart } from "./chat-reply";

// One tool call of a chat reply, as one line that opens (slice 13 Task 10). The open line shows the arguments that the
// model gave and the result that went to the model, as plain text.

// The name of each tool while it has no result. A name that is not here is a name that the model made up.
const LABELS: Readonly<Record<string, string>> = {
  find_scheme: "Find a scheme",
  open_scheme: "Open a scheme",
  read_open_scheme: "Read which scheme is open",
  read_question_set: "Read the questions",
  search_scheme: "Search the scheme",
  read_rules: "Read the rules",
  read_endorsements: "Read the endorsements",
  read_lookups: "Read the lookups",
  read_ratings: "Read the ratings",
  read_checks: "Read the checks",
  read_case: "Read the case",
  read_notes: "Read the notes",
  read_case_answers: "Read the answers of the case",
  read_submission: "Read the submission",
  read_submission_facts: "Read the facts of the submission",
  show_rules: "Show the rules",
  show_rule: "Open a rule",
  show_warnings: "Open the warnings of the rules",
  compare_insurers: "Compare the rules of two insurers",
  show_insurer_change: "List the rules of an insurer change",
  compare_schemes: "Compare the rules of two schemes",
  list_cases: "List the cases of the scheme",
  find_case: "Find a case",
  open_case: "Open a case",
  open_panel: "Open a panel",
  open_specification: "Open the product specification",
  open_export_tables: "Open the export tables",
  test_rules: "Test the rules on the case",
  compare_versions: "Compare two versions",
  make_answer_sets: "Make answer sets",
  draft_note: "Draft a note",
  propose_scheme_change: "Make a proposal",
  report_problem: "Draft a report of a problem",
  give_feedback: "Open the feedback form",
  propose_status_change: "Propose a status",
  map_submission: "Map the submission",
  propose_quote: "Show the quote",
  read_session_log: "Read the session log",
  read_help: "Read the help of Assist",
};

// With "Hide personal data", the line shows the real values, and the model has labels.
const HIDDEN_TEXT = {
  sent: "The request of the model, with the real values:",
  given: "Given to the model, with a label for each value that code found:",
} as const;

const STATE_WORDS = { waiting: "not started", running: "in progress" } as const;

function lineOf({ name, state, line }: ToolPart): string {
  if (state === "waiting" || state === "running") return `${Object.hasOwn(LABELS, name) ? LABELS[name] : "Unknown tool"}: ${STATE_WORDS[state]}`;
  return line;
}

// The arguments in a form that is easy to read, or the text as the model gave it.
function argumentsText(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
}

export function ToolLine({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return (
    <div className={`chat-tool chat-tool--${part.state}`}>
      <button type="button" className="chat-tool__line" aria-expanded={open} aria-controls={open ? detailsId : undefined} onClick={() => setOpen(!open)}>
        {lineOf(part)}
      </button>
      {part.state === "refused" && part.line === PUBLISHED_OPEN && <OpenSavedButton />}
      {open && (
        <div id={detailsId} className="chat-tool__details">
          <p>{part.hidden ? HIDDEN_TEXT.sent : "Sent by the model:"}</p>
          <pre>
            {part.name} {argumentsText(part.args)}
          </pre>
          {part.result !== "" && (
            <>
              <p>{part.hidden ? HIDDEN_TEXT.given : "Given to the model:"}</p>
              <pre>{part.result}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
