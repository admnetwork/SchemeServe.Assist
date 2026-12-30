import { parseQuestionSet } from "../../question-set/parse";
import { summarizeQuestionSet } from "../../question-set/summary";
import type { Question, QuestionOption, QuestionPage, QuestionSet, TableColumn } from "../../question-set/types";
import { tally } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type ChatTool } from "../tool";
import { failed, needsScheme, onOpenScheme } from "./common";

// The tool that reads the questions of the open scheme (slice 13 Task 10). It gives what the form asks and its limits, and it
// names the parts that it leaves out. JSON leaves out a field with no value.

const UNREADABLE = "Assist could not read the question set.";

// The parts that the list leaves out, as the note to the model names them.
export const LEFT_OUT = {
  triggers: "triggers",
  validators: "validators",
  defaults: "default values",
  charges: "charges, discounts, and loads",
  rating: "risk groups and rating settings",
  cancellation: "cancellation settings",
  documents: "document templates",
  display: "display settings",
  ids: "internal ids",
} as const;

type Use = "shown" | keyof typeof LEFT_OUT;

// The fields that a question and a column of a table have in the same form.
const CONTROL_USE = {
  ...{ formName: "shown", text: "shown", controlType: "shown", required: "shown", readOnly: "shown", options: "shown", fileLookup: "shown" },
  ...{ helpText: "shown", infoText: "shown", linkText: "shown", includeTime: "shown", maxWordLength: "shown", uploadTypes: "shown" },
  ...{ minDays: "shown", maxDays: "shown", minMonths: "shown", maxMonths: "shown", minYears: "shown", maxYears: "shown" },
  ...{ minDateOffset: "shown", maxDateOffset: "shown" },
  ...{ showOnFirstPremiumQuote: "shown", showOnMtaQuote: "shown", showOnRenewalQuote: "shown" },
  ...{ defaultValue: "defaults", defaultTime: "defaults", defaultChecked: "defaults", defaultModifier: "defaults", defaultRate: "defaults", defaultResult: "defaults" },
  ...{ privacyDocumentTemplateId: "documents", termsConditionsTemplateId: "documents", downloadDocumentTemplateId: "documents" },
  ...{ editTime: "display", isDropDownAutoComplete: "display", overrideDropdownCapacityLimit: "display", resetIfHidden: "display", group: "display" },
  cancellationCalculation: "cancellation",
} as const satisfies Partial<Record<keyof Question & keyof TableColumn, Use>>;

// The use of each field of Core. A field that is new in the types does not compile here, and a test compares these lists
// with the fields of the parser. So the note never says less than the list leaves out.
export const FIELD_USE = {
  page: {
    ...{ questionPageId: "shown", pageTitle: "shown", isPostQuote: "shown", isCalculationPage: "shown", isUnwritingPage: "shown", questions: "shown" },
    ...{ showOnFirstPremiumQuote: "shown", showOnMtaQuote: "shown", showOnRenewalQuote: "shown" },
    ...{ validators: "validators", questionTriggers: "triggers", stubTitle: "display", pageType: "display" },
  } satisfies Record<keyof QuestionPage, Use>,
  question: {
    ...CONTROL_USE,
    ...{ columns: "shown", terms: "shown", maxPageLimit: "shown", maxQuestionsPerPage: "shown" },
    ...{ charges: "charges", modifiers: "charges", isCoverage: "rating", percentageOf: "rating", riskGroup: "rating", riskGroupId: "rating" },
    ...{ tag: "display", questionId: "ids" },
  } satisfies Record<keyof Question, Use>,
  column: {
    ...CONTROL_USE,
    includeHour: "shown",
    ...{ key: "display", sum: "display", width: "display", excludeOnDocuments: "display", excludeValueFromMatrixPageRow: "display", reOrdered: "display" },
  } satisfies Record<keyof TableColumn, Use>,
  option: { key: "shown", value: "shown" } satisfies Record<keyof QuestionOption, Use>,
} as const;

type QuoteTypes = Pick<QuestionPage, "showOnFirstPremiumQuote" | "showOnMtaQuote" | "showOnRenewalQuote">;

export const ALL_QUOTES = ["new business", "adjustment", "renewal"] as const;

// The quote types that show the part, or undefined when each one shows it.
function quoteTypesOf({ showOnFirstPremiumQuote, showOnMtaQuote, showOnRenewalQuote }: QuoteTypes): string[] | undefined {
  if (showOnFirstPremiumQuote && showOnMtaQuote && showOnRenewalQuote) return undefined;
  return [...(showOnFirstPremiumQuote ? ["new business"] : []), ...(showOnMtaQuote ? ["adjustment"] : []), ...(showOnRenewalQuote ? ["renewal"] : [])];
}

// The value of each option, and its key when that is another text.
function optionsOf(options: readonly QuestionOption[] | undefined) {
  if (!options || options.length === 0) return undefined;
  return options.map(({ key, value }) => (key === null || value === null || key === value ? (value ?? key) : { key, value }));
}

// For the six date fields from minDays to maxYears, Core reads 0 as no limit (SchemeServe.QuoteApi/DAL/ValidationData.cs:561).
// For the two offsets, maxWordLength, maxPageLimit, and maxQuestionsPerPage, Core gives no meaning to 0. It never sends the 0
// (DefaultValueHandling.Ignore, SchemeServe.QuestionSetsApi/Models/QuestionSets/Question.cs:143-160). The note says so.
function controlOf(control: Question | TableColumn) {
  return {
    name: control.formName,
    text: control.text ?? undefined,
    type: control.controlType,
    required: control.required,
    readOnly: control.readOnly || undefined,
    quoteTypes: quoteTypesOf(control),
    options: optionsOf(control.options),
    lookup: control.fileLookup || undefined,
    help: control.helpText || undefined,
    info: control.infoText || undefined,
    linkText: control.linkText || undefined,
    minDays: control.minDays || undefined,
    maxDays: control.maxDays || undefined,
    minMonths: control.minMonths || undefined,
    maxMonths: control.maxMonths || undefined,
    minYears: control.minYears || undefined,
    maxYears: control.maxYears || undefined,
    minDateOffset: control.minDateOffset,
    maxDateOffset: control.maxDateOffset,
    includeTime: control.includeTime || undefined,
    maxWordLength: control.maxWordLength,
    uploadTypes: control.uploadTypes || undefined,
  };
}

function questionOf(question: Question) {
  const { columns, terms, maxPageLimit, maxQuestionsPerPage } = question;
  return {
    ...controlOf(question),
    text: question.text,
    terms: terms.length > 0 ? terms : undefined,
    maxPageLimit,
    maxQuestionsPerPage,
    columns: columns.length > 0 ? columns.map((column) => ({ ...controlOf(column), includeHour: column.includeHour || undefined })) : undefined,
  };
}

function pageOf(page: QuestionPage) {
  const kind = page.isCalculationPage ? "calculation" : page.isUnwritingPage ? "underwriting" : undefined;
  return {
    id: page.questionPageId,
    title: page.pageTitle,
    kind,
    isPostQuote: page.isPostQuote || undefined,
    quoteTypes: quoteTypesOf(page),
    questions: page.questions.map(questionOf),
  };
}

// Each page and each question as the tools give them. search_scheme searches the same parts.
export const questionPages = (set: QuestionSet) => set.questionPages.map(pageOf);

// The limits: SchemeServe.QuoteApi/DAL/ValidationData.cs:561-611 in Core.
const NOTE = [
  "The list has each page and each question.",
  "counts has the number of the questions that are required, and the number of the questions of each type. It does not count the columns of a table.",
  "quoteTypes is there only for a part that does not show on each quote type.",
  "minDays, minMonths, and minYears count back into the past. maxDays, maxMonths, and maxYears count forward into the future.",
  "With none of the three min fields, the date control sets no limit in the past. With none of the three max fields, it sets no limit in the future.",
  "maxWordLength is a maximum length. SchemeServe does not say if it counts words or characters, so do not give a unit.",
  "If maxWordLength, maxPageLimit, maxQuestionsPerPage, minDateOffset, or maxDateOffset is absent, it is 0 or not set. SchemeServe does not say what that means, so do not say that there is no limit.",
  `The list leaves out these parts: ${Object.values(LEFT_OUT).join("; ")}.`,
  "Do not conclude anything about a part that it leaves out. A validator can also limit an answer. If the person asks about such a part, say that you did not read it.",
].join(" ");

function count(value: number, one: string): string {
  return `${value} ${one}${value === 1 ? "" : "s"}`;
}

function counts(set: QuestionSet) {
  const { pages, questions } = summarizeQuestionSet(set);
  return { pages, questions, line: `Read ${count(questions, "question")} on ${count(pages, "page")}` };
}

function questionCounts(set: QuestionSet) {
  const questions = set.questionPages.flatMap((page) => page.questions);
  return { required: questions.filter(({ required }) => required).length, type: tally(questions.map(({ controlType }) => controlType)) };
}

export const readQuestionSet: ChatTool<Record<string, never>> = {
  name: "read_question_set",
  class: "read",
  source: "scheme",
  description:
    "Read the pages and the questions of the open scheme, in the version that is open: the name, text, type, options, and columns of each question. It takes no argument. If no scheme is open, use open_scheme first.",
  help: "Reads the pages and the questions of the open scheme.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: needsScheme,
  run: onOpenScheme(UNREADABLE, async (_args, { environment, scheme }, { reads }) => {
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
        scheme,
        note: `Pages: ${pages}. Questions: ${questions}. ${NOTE}`,
        data: { counts: questionCounts(parsed.set), pages: questionPages(parsed.set) },
      }),
      line,
    };
  }),
};
