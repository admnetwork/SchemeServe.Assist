import { DATE_TYPES, isMultiRow, NUMBER_QUESTION_TYPES, parseControlType, type ControlType } from "../question-set/control-types";
import { upper } from "./rule-match";
import type { DisplayTriggerAction, Question, QuestionPage, QuestionSet, Rule, TableColumn } from "../question-set/types";

// The behaviour of a question set for one quote type: for each question its options, its default, its display
// triggers, and its required flag. The mapping task reads it as its curated context. Spec:
// docs/specs/doing/slice-5-ingestion-and-quotes.md, "The curated context carries the question set's behaviour".
// Source: ../SchemeServe.Core. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs.

// The quote type of a quote request: CaseRecordTypes FirstPremium, Adjustment, or Renewal (VD:74-76).
export type QuoteType = "FirstPremium" | "Adjustment" | "Renewal";

// One question that Core's check knows for the quote type. A column of a multi-row question is a separate entry.
export type ScopedQuestion = {
  // The form name, or "<parent>_<column>" for a column (VD:123, VD:754).
  name: string;
  pageId: string;
  // The form name of the multi-row question of a column, or null.
  parent: string | null;
  question: Question;
  column: TableColumn | null;
  controlType: string | null;
  // True when Core adds a required rule: the Required flag, except on a multi-row type (VD:110-113, VD:137-140,
  // VD:721-724).
  required: boolean;
};

export type QuoteScope = {
  pages: QuestionPage[];
  questions: ScopedQuestion[];
  // The multi-row questions with columns, and the raw control type of each (VD:117-119), in set order.
  multiRow: Map<string, string>;
  // Each column name "<parent>_<column>" of the quote type and its multi-row question (VD:142), in set order.
  columnParents: Map<string, Question>;
};

function hasQuoteType(item: { showOnFirstPremiumQuote: boolean; showOnMtaQuote: boolean; showOnRenewalQuote: boolean }, quoteType: QuoteType): boolean {
  switch (quoteType) {
    case "FirstPremium":
      return item.showOnFirstPremiumQuote;
    case "Adjustment":
      return item.showOnMtaQuote;
    case "Renewal":
      return item.showOnRenewalQuote;
  }
}

// The quote stage is Quote, so a post-quote page is out (VD:72-73).
export function pageInScope(page: QuestionPage, quoteType: QuoteType): boolean {
  return !page.isPostQuote && hasQuoteType(page, quoteType);
}

// The question types that Core leaves out. QuestionControlType.Parse ignores case (VD:98-104).
const LEFT_OUT: readonly ControlType[] = ["Total", "TotalLoad", "TotalDiscount", "SmallTitle", "Title"];

// The column types that Core leaves out. VD:129-133 compares the column's text with each type's Value, with case.
const LEFT_OUT_COLUMNS: readonly string[] = LEFT_OUT;

// The questions that Core's check knows for the quote type, as VD:70-160 builds them. A question with no form name
// is left out, because Core cannot key it.
export function quoteScope(set: QuestionSet, quoteType: QuoteType): QuoteScope {
  const pages = set.questionPages.filter((page) => pageInScope(page, quoteType));
  const questions: ScopedQuestion[] = [];
  const multiRow = new Map<string, string>();
  const columnParents = new Map<string, Question>();
  for (const page of pages) {
    const pageId = page.questionPageId ?? "";
    for (const question of page.questions) {
      if (!hasQuoteType(question, quoteType) || question.formName === null) continue;
      const type = parseControlType(question.controlType);
      if (type !== null && LEFT_OUT.includes(type)) continue;
      const multi = isMultiRow(question.controlType);
      questions.push({
        name: question.formName,
        pageId,
        parent: null,
        question,
        column: null,
        controlType: question.controlType,
        required: question.required && !multi,
      });
      if (!multi || question.columns.length === 0) continue;
      multiRow.set(question.formName, question.controlType);
      for (const column of question.columns) {
        // Since Core bf9bbe50a (2026-12-14), a column that the quote type does not show is out (VD:123-136). A rule on it
        // then reads its name with no row. ss-assist-app/README.md says what an older Core does.
        if (!hasQuoteType(column, quoteType)) continue;
        const name = `${question.formName}_${column.formName ?? ""}`;
        columnParents.set(name, question);
        if (column.controlType !== null && LEFT_OUT_COLUMNS.includes(column.controlType)) continue;
        const columnType = column.controlType;
        questions.push({
          name,
          pageId,
          parent: question.formName,
          question,
          column,
          controlType: columnType,
          required: column.required && !isMultiRow(columnType),
        });
      }
    }
  }
  return { pages, questions, multiRow, columnParents };
}

// A default as Core sets it at :initialise: "checked" for a ticked box, else the default value (VD:244-267).
// A token is a date word that stands for a date. A placeholder is a select prompt, not an option.
export type DefaultBehaviour = { kind: "value" | "token" | "placeholder"; value: string };

// setBehaviour gives list, lookup, or none. The curated context gives long-list in place of a list or a read lookup
// with more options than one Clef call takes (long-lists.ts). A long list has no option list.
export type OptionsBehaviour = { kind: "list"; values: string[] } | { kind: "lookup"; lookupId: string } | { kind: "long-list" } | { kind: "none" };

export type RuleBehaviour = Pick<Rule, "testQuestionName" | "testType" | "testValueType" | "testValue">;

export type TriggerBehaviour = { action: DisplayTriggerAction; rules: RuleBehaviour[] };

export type QuestionBehaviour = {
  name: string;
  pageId: string;
  parent: string | null;
  text: string | null;
  controlType: string | null;
  required: boolean;
  options: OptionsBehaviour;
  default: DefaultBehaviour | null;
  // The question triggers whose target is this name, in set order. Core keys them by the exact name (VD:196-215).
  triggers: TriggerBehaviour[];
};

export type PageBehaviour = {
  pageId: string;
  title: string | null;
  // The page triggers of this page, in set order (VD:162-186).
  triggers: TriggerBehaviour[];
  questions: QuestionBehaviour[];
};

export type SetBehaviour = { pages: PageBehaviour[] };

// The date words that stand for the time now. RuleEvaluationService.cs:20 lists "[Now]" and "today".
// The spec names "Today" on a start date (Facts, "Initialise"). The match here ignores case.
const DATE_TOKENS: ReadonlySet<string> = new Set(["today", "[now]"]);

// "- Select -" and "-select-" both become "select". The spec names both.
export function isPlaceholder(value: string): boolean {
  const folded = value.toLowerCase().replace(/[\s-]/g, "");
  return folded === "select" || folded === "pleaseselect";
}

function defaultOf(controlType: string | null, defaultValue: string | null | undefined, defaultChecked: boolean | undefined): DefaultBehaviour | null {
  if (defaultChecked === true) return { kind: "value", value: "checked" };
  if (defaultValue === null || defaultValue === undefined || defaultValue === "") return null;
  const type = parseControlType(controlType);
  if (type !== null && DATE_TYPES.includes(type) && DATE_TOKENS.has(defaultValue.trim().toLowerCase())) return { kind: "token", value: defaultValue };
  if (isPlaceholder(defaultValue)) return { kind: "placeholder", value: defaultValue };
  return { kind: "value", value: defaultValue };
}

// A choice sends the option value. Core's options check joins the values (VD:358, VD:364).
// A FileLookup has no options in the set. It names its data lookup.
// A date or number question can keep an old option list after a change of its type. Core checks only the format of
// these types and never reads their options (VD:313-328), so the list is not a choice.
function optionsOf(controlType: string | null, fileLookup: string | null | undefined, options: readonly { value: string | null }[] | undefined): OptionsBehaviour {
  const type = parseControlType(controlType);
  if (type === "FileLookup" && fileLookup) return { kind: "lookup", lookupId: fileLookup };
  if (type !== null && (DATE_TYPES.includes(type) || NUMBER_QUESTION_TYPES.includes(type))) return { kind: "none" };
  const values = (options ?? []).flatMap((option) => (option.value === null ? [] : [option.value]));
  return values.length > 0 ? { kind: "list", values } : { kind: "none" };
}

function triggerOf(trigger: { action: DisplayTriggerAction; rules: Rule[] }): TriggerBehaviour {
  return {
    action: trigger.action,
    rules: trigger.rules.map((rule) => ({
      testQuestionName: rule.testQuestionName,
      testType: rule.testType,
      testValueType: rule.testValueType,
      testValue: rule.testValue,
    })),
  };
}

export function setBehaviour(set: QuestionSet, quoteType: QuoteType): SetBehaviour {
  const scope = quoteScope(set, quoteType);
  const questionTriggers = scope.pages.flatMap((page) => page.questionTriggers);
  const pages = scope.pages.map((page): PageBehaviour => {
    const pageId = page.questionPageId ?? "";
    return {
      pageId,
      title: page.pageTitle,
      triggers: set.pageTriggers.filter((trigger) => trigger.pageName !== null && trigger.pageName.toLowerCase() === pageId.toLowerCase()).map(triggerOf),
      questions: scope.questions
        .filter((scoped) => scoped.pageId === pageId && page.questions.includes(scoped.question))
        .map((scoped): QuestionBehaviour => {
          const source = scoped.column ?? scoped.question;
          return {
            name: scoped.name,
            pageId,
            parent: scoped.parent,
            text: source.text ?? null,
            controlType: scoped.controlType,
            required: scoped.required,
            options: optionsOf(scoped.controlType, source.fileLookup, source.options),
            default: defaultOf(scoped.controlType, source.defaultValue, source.defaultChecked),
            triggers: questionTriggers.filter((trigger) => trigger.targetQuestion === scoped.name).map(triggerOf),
          };
        }),
    };
  });
  return { pages };
}

// The options of a FileLookup: the first column of its rows, once each, in row order. An empty or null cell is not
// an option.
export function lookupOptions(rows: readonly (readonly (string | null)[])[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const value = row[0];
    // A placeholder row is a select prompt, not an option.
    if (value !== null && value !== undefined && value !== "" && !isPlaceholder(value)) seen.add(value);
  }
  return [...seen];
}

// The label of each option whose label differs from its value, by folded form name. The review shows the label, as
// design/README.md says for the option 10000000.
export function optionLabels(set: QuestionSet): Map<string, Map<string, string>> {
  const labels = new Map<string, Map<string, string>>();
  const add = (name: string, options: readonly { key: string | null; value: string | null }[] | undefined) => {
    const own = new Map<string, string>();
    for (const option of options ?? []) {
      if (option.key !== null && option.value !== null && option.key !== "" && option.key !== option.value) own.set(option.value, option.key);
    }
    if (own.size > 0) labels.set(upper(name), own);
  };
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      add(question.formName ?? "", question.options);
      for (const column of question.columns ?? []) add(`${question.formName}_${column.formName}`, column.options);
    }
  }
  return labels;
}
