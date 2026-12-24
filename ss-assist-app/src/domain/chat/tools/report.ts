import type { ParseIssue } from "../../question-set/parse";
import { hasWords, type ReportWords } from "../../session-log/report";
import { readArgs, type ChatTool } from "../tool";
import { shownResult } from "./views";

// The tools for "Report a problem" and "Give feedback" (slice 13 Task 23). Each one opens the form of its button. No tool can
// press Copy or Download, and no argument takes a line of the log, an environment, or a time: code writes those.
// They read no source. A tool must name one, so they name the scheme. With it off, the model names the button.

const WORDS = ["wanted", "happened", "expected"] as const satisfies readonly (keyof ReportWords)[];

const word = (description: string) => ({ type: "string", description });

export const reportProblem: ChatTool<ReportWords> = {
  name: "report_problem",
  class: "generate",
  source: "scheme",
  byHand: 'The person can press "Report a problem" below the message box.',
  description:
    'Open "Report a problem" for the person, with your draft of the words. Use it when the person wants to report a fault of Assist. Use only what the person said and what happened in this conversation, and give an empty text for a part that you do not know. Write no name, answer, or text of a case, a client, or a submission. Code adds the environment, the scheme id, the version, the times, and the log lines, so do not write them. The person edits the report and sends it. Assist sends it to nobody.',
  help: "Opens the report of a problem with a draft of the words. You edit it, then copy or download it.",
  schema: {
    type: "object",
    properties: { wanted: word("What the person tried to do."), happened: word("What happened."), expected: word("What the person expected.") },
    required: [...WORDS],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, WORDS);
    if (!read.ok) return read;
    const { wanted, happened, expected } = read.fields;
    const isText = (text: unknown): text is string => typeof text === "string" && !/\p{Surrogate}/u.test(text);
    if (isText(wanted) && isText(happened) && isText(expected)) {
      const args = { wanted, happened, expected };
      return hasWords(args) ? { ok: true, args } : { ok: false, issues: [{ path: "$", message: "expected words in one part or more" }] };
    }
    const issues: ParseIssue[] = WORDS.filter((name) => !isText(read.fields[name])).map((name) => ({ path: `$.${name}`, message: "expected a text" }));
    return { ok: false, issues };
  },
  blocked: () => "",
  async run(words, _state, { views }) {
    return shownResult(await views.openReport(words), ({ kept }) => ({
      state: "done",
      text: [
        kept
          ? "The report is open. The person already wrote words in it, so Assist kept them and did not use your draft. You do not get the words. Ask the person to add what is missing."
          : "The report is open with your draft.",
        "Code added the environment, the version, the times, and the log lines. The person edits the report, and then copies or downloads it. Assist sends it to nobody, so the person must send it.",
      ].join(" "),
      line: kept ? 'Opened "Report a problem" and kept the words of the person' : 'Opened "Report a problem" with a draft',
    }));
  },
};

export const giveFeedback: ChatTool<Record<string, never>> = {
  name: "give_feedback",
  class: "view",
  source: "scheme",
  byHand: 'The person can press "Give feedback" below the message box.',
  description: 'Open "Give feedback" for the person: a comment box on Assist. Use it for an opinion or an idea. For a fault, use report_problem. You cannot write the comment.',
  help: 'Opens "Give feedback". You write a comment, then copy or download it with the conversation.',
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: () => "",
  async run(_args, _state, { views }) {
    return shownResult(await views.openFeedback(), () => ({
      state: "done",
      text: "The comment box is open. The person writes the comment, and then copies or downloads the file. The file has the whole conversation. Assist sends it to nobody, so the person must send it.",
      line: 'Opened "Give feedback"',
    }));
  },
};
