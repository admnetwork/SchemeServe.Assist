import { NOT_READ_TEXT } from "../../ingest/file-bundle";
import type { FactView, ReviewModel } from "../../ingest/review";
import type { Submission } from "../../ingest/submission";
import { counted, pageFrom } from "../index-text";
import { sourceText } from "../source-text";
import type { ChatState, ChatTool, Personal, SubmissionData } from "../tool";
import { safeAnswer, safeLines } from "../withheld";
import { failed, FROM_SCHEMA, numberArgs, pastEnd, readLine, refused } from "./common";

// The tools that read the submission in the page (slice 13 Task 14): its text, and its facts and decisions.
// runCall refuses the call when the person does not share the submission, and with "Hide personal data", because code
// cannot hide the personal data of a whole document yet (spec, "Hide personal data", point 7).

const NOT_OPEN = "No submission is open.";
const submissionBlocked = ({ submission }: ChatState): string => (submission ? "" : NOT_OPEN);

const NOT_HIDDEN: Personal = { complete: false };
const HELD = "withheld is true where code held back a value. It can be a password, a key, or bank details.";
const schema = { type: "object", properties: { from: FROM_SCHEMA }, required: [], additionalProperties: false };

const pagesOf = (pages: Submission["unreadPages"]): number[] | undefined => (pages && pages.length > 0 ? pages.map(({ page }) => page) : undefined);

function filesOf({ files }: Submission) {
  return files?.map(({ name, kind, characters, notRead, unreadPages }) => ({ name, kind, characters, notRead: notRead && NOT_READ_TEXT[notRead], pagesNotRead: pagesOf(unreadPages) }));
}

// What the text does not have. A bundle can name its pages in each file, and also in the list of the whole submission.
function missing({ files = [], unreadPages = [] }: Submission): string {
  const unreadFiles = files.filter(({ notRead }) => notRead !== undefined).length;
  const pages = Math.max(unreadPages.length, files.reduce((sum, file) => sum + (file.unreadPages?.length ?? 0), 0));
  const parts = [...(unreadFiles > 0 ? [counted(unreadFiles, "file")] : []), ...(pages > 0 ? [counted(pages, "page")] : [])];
  return parts.length === 0 ? "" : `The submission is not complete: Assist did not read ${parts.join(" and ")}. `;
}

export const readSubmission: ChatTool<{ from?: number }> = {
  name: "read_submission",
  class: "read",
  source: "submission",
  description:
    "Read the text of the submission that is open in the page, in lines, with its files and the pages that Assist did not read. For a quote request, it gives the answers of the request. Use read_submission_facts for the facts and the decisions.",
  help: "Reads the text of the submission.",
  schema,
  parse: (value) => numberArgs(value, ["from"]),
  blocked: submissionBlocked,
  async run({ from = 1 }, { submission: open, environment }) {
    if (!open) return failed(NOT_OPEN, { kind: "not-opened" });
    const { submission } = open;
    const file = { name: submission.name, kind: submission.kind, pagesNotRead: pagesOf(submission.unreadPages) };
    const { request } = submission;
    if (request) {
      const all = request.answers.map(({ questionName, value }) => {
        const safe = value === null ? null : safeAnswer(questionName, null, String(value), false);
        return safe === null && value !== null ? { name: questionName, withheld: true } : { name: questionName, value: safe, ...(safe === value || value === null ? {} : { withheld: true }) };
      });
      const page = pageFrom(all, from, "answer");
      if (!page) return pastEnd(all.length);
      return {
        state: "done",
        text: sourceText({
          source: "the quote request in the page",
          environment,
          from: "the submission",
          note: `${page.note} The submission is a quote request. ${HELD} noValue has the names of the answers with no value in the request. The result leaves out the ids of the request.`,
          data: { file, purpose: request.kind, cover: request.cover, answers: page.items, noValue: request.nullNames },
        }),
        line: `${readLine(page, "answer")} of the quote request`,
        personal: NOT_HIDDEN,
      };
    }
    const { lines, held } = safeLines(submission.text.split(/\r?\n/));
    const page = pageFrom(lines, from, "line");
    if (!page) return pastEnd(lines.length);
    const byModel = submission.visionPages?.length ?? 0;
    return {
      state: "done",
      text: sourceText({
        source: "the text of the submission in the page",
        environment,
        from: "the submission",
        note: [
          `${missing(submission)}${page.note}`,
          ...(byModel > 0 ? [`A model read ${counted(byModel, "page")} from an image, so the text of such a page can have errors.`] : []),
          ...(held > 0 ? [`Lines with a part that code held back: ${held}. The text "withheld" is in the place of a password, a key, or bank details.`] : []),
        ].join(" "),
        data: { file, files: filesOf(submission), lines: page.items },
      }),
      line: `${readLine(page, "line")} of the submission`,
      personal: NOT_HIDDEN,
    };
  },
};

const NO_FACTS: Readonly<Record<SubmissionData["stage"], string>> = {
  cleaning: "The person makes a clean copy of the submission first.",
  loading: "Assist still reads the submission.",
  mapping: "The model still maps the submission.",
  failed: "The mapping of the submission failed.",
  ready: "The submission has no mapping, because the person answers by hand or gave a quote request.",
};

const answerOf = ({ questionText, formName, value }: FactView) => ({ question: questionText ?? undefined, questionName: formName ?? undefined, answer: value });

// The outcome of a fact, as the review shows it.
function outcomeOf(id: string, review: ReviewModel | undefined, decisions: SubmissionData["decisions"]): Record<string, unknown> {
  const decision = decisions.find(({ factIds }) => factIds.includes(id));
  if (decision) return { state: `decision ${decision.number}` };
  const [first, ...others] = review?.pages.flatMap(({ facts }) => facts).filter((fact) => fact.id === id) ?? [];
  if (first) return { state: "mapped", ...answerOf(first), ...(others.length > 0 ? { otherAnswers: others.map(answerOf) } : {}) };
  const unused = review?.unused.find((fact) => fact.id === id);
  if (unused) return { state: unused.state, reason: unused.reason };
  const issue = [...(review?.withIssue ?? []), ...(review?.notMapped ?? []), ...(review?.unplaced ?? [])].find((fact) => fact.id === id);
  return issue ? { state: "open issue", reason: issue.message, clarification: issue.question } : { state: "no outcome" };
}

// True when a part of the item can be a credential or bank details.
function holdsBack(label: string, value: string, quote: string, outcome: Record<string, unknown>): boolean {
  const { question, questionName, answer } = outcome;
  if (safeAnswer(label, null, value, false) !== value || safeLines(quote.split("\n")).held > 0) return true;
  return typeof answer === "string" && safeAnswer(typeof questionName === "string" ? questionName : "", typeof question === "string" ? question : null, answer, false) !== answer;
}

export const readSubmissionFacts: ChatTool<{ from?: number }> = {
  name: "read_submission_facts",
  class: "read",
  source: "submission",
  description:
    "Read the facts that Assist found in the submission, each with its quote and the question that it answers, and the decisions that the person has or had to make.",
  help: "Reads the facts and the decisions of the submission.",
  schema,
  parse: (value) => numberArgs(value, ["from"]),
  blocked: submissionBlocked,
  async run({ from = 1 }, { submission: open, environment }) {
    if (!open) return failed(NOT_OPEN, { kind: "not-opened" });
    const { mapping, review, decisions, stage } = open;
    if (!mapping) return refused(NO_FACTS[stage], "The submission has no facts.");
    const facts = mapping.facts.map(({ id, label, value, quote }) => {
      const outcome = outcomeOf(id, review, decisions);
      return holdsBack(label, value, quote, outcome) ? { fact: id, label, state: outcome.state, withheld: true } : { fact: id, label, value, quote, ...outcome };
    });
    const rows = decisions.map(({ number, kind, text, name, formName, message, closed, factIds }) => {
      const given = closed?.answers.map((answer) => safeAnswer(answer.name, text, answer.value, false));
      const answers = given?.filter((answer): answer is string => answer !== null);
      return {
        ...{ decision: number, kind, question: text ?? undefined, questionName: formName ?? name, message, state: closed ? "closed" : "open", facts: factIds },
        ...(answers && given ? { answers, ...(answers.length < given.length ? { withheld: true } : {}) } : {}),
      };
    });
    const page = pageFrom([...facts, ...rows], from, "item");
    if (!page) return pastEnd(facts.length + rows.length);
    const counts = `${counted(facts.length, "fact")} and ${counted(rows.length, "decision")}`;
    return {
      state: "done",
      text: sourceText({
        source: "the facts of the submission in the page",
        environment,
        from: "the submission",
        note: `${missing(open.submission)}The mapping has ${counts}. ${page.note} A model made the facts and their labels from the submission. A decision that is open waits for the person. ${HELD}`,
        data: { items: page.items },
      }),
      line: page.complete ? `Read ${counts}` : `${readLine(page, "item")} of the facts and decisions`,
      personal: NOT_HIDDEN,
    };
  },
};
