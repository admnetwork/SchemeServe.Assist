// The sheet of the basic questions: basic-questions.md for Nic and Ben, in plain English.

import { ANSWER_KEY } from "./answer-key";
import { BASIC_APPROVAL, BASIC_QUESTIONS, NEEDED_ANSWERS, sourceText } from "./basic";

const BASIC_SHEET_APPROVAL = `${BASIC_APPROVAL.by} approved this list on ${BASIC_APPROVAL.date}.${BASIC_APPROVAL.provisional ? " The approval is provisional. Ask Nic again, with detail, at the first scored results." : ""}`;

export function basicSheet(): string {
  const choices = Object.values(BASIC_QUESTIONS);
  return `${[
    "# The basic questions of E4",
    "",
    "This page is for Nic and Ben. It says which questions of `specification.txt` a build must never miss.",
    "",
    BASIC_SHEET_APPROVAL,
    "",
    "A question is basic when a case can be set up, priced, or accepted wrongly without it. This includes who, what, and when. It also includes each question that a rate, a referral, or a decline uses.",
    "",
    `${choices.filter(({ basic }) => basic).length} of the ${choices.length} questions are basic. ${choices.filter(({ doubt }) => doubt !== undefined).length} choices are not certain, and the column "Please decide" says why.`,
    "",
    "A basic question also counts as missing in two other cases. Its list does not have each answer that a rule or a rate names. Or the build asks it one time for the policy, and it is a question of each property.",
    "",
    "Read each row, and tell the agent which choices are wrong. A test makes this page from `basic.ts`.",
    "",
    "| Ref | Question | Basic | Why | Please decide |",
    "|---|---|---|---|---|",
    ...ANSWER_KEY.map(({ ref, text }) => {
      const { basic, why, from, doubt } = BASIC_QUESTIONS[ref]!;
      return `| ${ref} | ${text} | ${basic ? "Yes" : "No"} | ${[why, ...from.map((source) => `Section ${sourceText(source)}.`)].join(" <br>")} | ${doubt ?? ""} |`;
    }),
    "",
    "## The answers that a list must have",
    "",
    "| Ref | Answer | The rule or the rate |",
    "|---|---|---|",
    ...Object.entries(NEEDED_ANSWERS).flatMap(([ref, answers]) => answers.map(({ answer, from }) => `| ${ref} | ${answer} | Section ${sourceText(from)}. |`)),
  ].join("\n")}\n`;
}
