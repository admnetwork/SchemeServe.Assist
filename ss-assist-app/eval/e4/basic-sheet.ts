// The sheet of the basic questions: basic-questions.md for Nic and Ben, in plain English.

import { ANSWER_KEY } from "./answer-key";
import { BASIC_APPROVAL, BASIC_QUESTIONS, type BasicSource } from "./basic";

// A row of a table in the specification, with commas in place of its lines.
const wordsOf = ({ section, quote }: BasicSource) => `${section}: "${quote.split("|").map((cell) => cell.trim()).filter(Boolean).join(", ")}".`;

export function basicSheet(): string {
  const choices = Object.values(BASIC_QUESTIONS);
  return `${[
    "# The basic questions of E4",
    "",
    "This page is for Nic and Ben. It says which questions of `specification.txt` a build must never miss.",
    "",
    BASIC_APPROVAL === null ? "**Nobody approved this list yet. It is a proposal.**" : `${BASIC_APPROVAL.by} approved this list on ${BASIC_APPROVAL.date}.`,
    "",
    "A question is basic when a case can be set up, priced, or accepted wrongly without it. This includes who, what, and when. It also includes each question that a rate, a referral, or a decline uses.",
    "",
    `${choices.filter(({ basic }) => basic).length} of the ${choices.length} questions are basic. ${choices.filter(({ doubt }) => doubt !== undefined).length} choices are not certain, and the column "Please decide" says why.`,
    "",
    "Read each row, and tell the agent which choices are wrong. A test makes this page from `basic.ts`.",
    "",
    "| Ref | Question | Basic | Why | Please decide |",
    "|---|---|---|---|---|",
    ...ANSWER_KEY.map(({ ref, text }) => {
      const { basic, why, from, doubt } = BASIC_QUESTIONS[ref]!;
      return `| ${ref} | ${text} | ${basic ? "Yes" : "No"} | ${[why, ...from.map((source) => `Section ${wordsOf(source)}`)].join(" <br>")} | ${doubt ?? ""} |`;
    }),
  ].join("\n")}\n`;
}
