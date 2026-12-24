import { parseQuestionSet } from "../../question-set/parse";
import { summarizeQuestionSet } from "../../question-set/summary";
import type { Question, QuestionOption, QuestionPage, QuestionSet, TableColumn } from "../../question-set/types";
import { sourceText } from "../source-text";
import { readArgs, type ChatTool } from "../tool";
import { failed } from "./scheme";

// The tool that reads the questions of the open scheme (slice 13 Task 10). It gives what the form asks, and it names the
// parts that it leaves out. JSON leaves out a field with no value.

const UNREADABLE = "Assist could not read the question set.";

function optionTexts(options: readonly QuestionOption[] | undefined): (string | null)[] | undefined {
  return options && options.length > 0 ? options.map(({ key, value }) => value ?? key) : undefined;
}

function columnOf({ formName, text, controlType, required, options, fileLookup, helpText }: TableColumn) {
  return { name: formName, text: text ?? undefined, type: controlType, required, options: optionTexts(options), lookup: fileLookup || undefined, help: helpText || undefined };
}

function questionOf({ formName, text, controlType, required, options, fileLookup, helpText, infoText, columns }: Question) {
  return {
    name: formName,
    text,
    type: controlType,
    required,
    options: optionTexts(options),
    lookup: fileLookup || undefined,
    help: helpText || undefined,
    info: infoText || undefined,
    columns: columns.length > 0 ? columns.map(columnOf) : undefined,
  };
}

function pageOf(page: QuestionPage) {
  const kind = page.isCalculationPage ? "calculation" : page.isUnwritingPage ? "underwriting" : undefined;
  return { id: page.questionPageId, title: page.pageTitle, kind, questions: page.questions.map(questionOf) };
}

function count(value: number, one: string): string {
  return `${value} ${one}${value === 1 ? "" : "s"}`;
}

function counts(set: QuestionSet) {
  const { pages, questions } = summarizeQuestionSet(set);
  return { pages, questions, line: `Read ${count(questions, "question")} on ${count(pages, "page")}` };
}

export const readQuestionSet: ChatTool<Record<string, never>> = {
  name: "read_question_set",
  class: "read",
  description:
    "Read the pages and the questions of the open scheme, in the version that is open: the name, text, type, options, and columns of each question. It takes no argument. If no scheme is open, use open_scheme first.",
  help: "Reads the pages and the questions of the open scheme.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: ({ scheme }) => (scheme ? "" : "No scheme is open. Open a scheme first."),
  async run(_args, { environment, scheme }, { reads }) {
    // blocked refuses a call with no scheme before this point.
    if (!scheme) return failed(UNREADABLE, { kind: "not-opened" });
    const read = await reads.getQuestionSet(scheme.schemeId, scheme.version);
    if (!read.ok) return failed(UNREADABLE, read);
    const parsed = parseQuestionSet(read.data);
    if (!parsed.ok) return failed(UNREADABLE, { kind: "bad-json" });
    const { pages, questions, line } = counts(parsed.set);
    return {
      state: "done",
      text: sourceText({
        source: `the ${scheme.version} question set of the open scheme`,
        environment,
        note: `Pages: ${pages}. Questions: ${questions}. The list has each page and each question. It leaves out triggers, validators, defaults, and risk groups.`,
        data: { scheme, pages: parsed.set.questionPages.map(pageOf) },
      }),
      line,
    };
  },
};
