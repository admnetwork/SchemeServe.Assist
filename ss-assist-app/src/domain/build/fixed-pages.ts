import { mapSetReferences, type SetReference, type SetReferencePlace } from "../change/remove-effects";
import { decodeEntities, textTokenPositions } from "../change/system-id-references";
import type { SourceId } from "../bundle/types";
import { buildNameIndex } from "../question-set/names";
import type { PageTrigger, Question, QuestionPage, QuestionSet, Rule } from "../question-set/types";
import { buildFromUnits, sizeOf, type ActurisBuild, type BuildInput } from "./acturis-build";
import type { UnitRecord } from "./coverage";
import { NameSet, rowCountNames, takenNames } from "./names";

// The fixed pages of an Acturis build (slice 11 Task 13): the pages that the workbook does not hold. The build copies them
// from the reference set. docs/acturis-conventions.md gives the rules, under "Fixed pages".
//
// A copied page keeps each id of the reference, so its slots are the slots of an export of the reference. The build
// changes only the test questions of a page trigger that never shows its page. Any question can take such a test. Each
// other page trigger is a real condition, and the build changes nothing in it. The build reports a reference to a question
// that the new set does not have, and it changes no such reference.

// The pages by title, in their order after the built pages (fixed-page-list).
export const FIXED_PAGE_TITLES = [
  "Underwriting",
  "Commercial Adjustments",
  "Excess",
  "Requested Acturis SI",
  "Rate Versions",
  "Calculations",
  "Cover Details",
  "Endorsements",
] as const;

// The reference of BuiltOrigin, with the name of its scheme.
export type ReferenceSource = { schemeName: string; bundleId: string; schemeId: SourceId };

// - page-missing: the reference set has no page with the title.
// - page-repeated: more than one page has the title, so the title does not identify the page. The build copies none.
// - no-premises: the reference set has no MultiPage with an Address as its key question. The list of product columns is
//   then empty.
// - no-trigger-question: no built question of "Client Details" can take the triggers that never show a page. They keep
//   their test question.
//   Core reads no answer for a question that does not exist as "" (SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs:141-143).
// - page-can-show: a copied page is on for a quote type, and its triggers do not always hide it.
export type FixedPageProblemKind = "page-missing" | "page-repeated" | "no-premises" | "no-trigger-question" | "page-can-show";
export type FixedPageProblem = { kind: FixedPageProblemKind; message: string; title?: string };

// A reference of a copied page to a name that no copied page has. For the place "text", name is the token as the text
// has it, and field is the path of the text in the question or the page. The place "page-trigger-test" is only for a trigger
// that is a real condition, and for a name that the built pages do not have too.
export type DanglingReference = {
  pageId: string;
  pageTitle: string;
  place: SetReferencePlace | "text";
  name: string;
  // The question that holds the reference. Null for a trigger, a validator, and a text of the page itself.
  question: string | null;
  field?: string;
  // False when the reference set does not have the name, so the reference did not work there.
  inReference: boolean;
};

// The premises MultiPage of the reference set (product-columns-not-copied). columns holds the product columns, and
// otherColumns is the count of the other columns.
export type ReferencePremises = {
  pageId: string;
  pageTitle: string;
  multiPage: string;
  columns: { formName: string; text: string; controlType: string | null }[];
  charges: { formName: string; name: string; riskGroup: string | null }[];
  otherColumns: number;
};

// The parts of the reference set that the build does not copy.
export type NotCopied = { pages: { pageId: string; title: string; questions: number }[]; premises: ReferencePremises[] };

export type FixedPages = {
  // The reference set with only the fixed pages, their page triggers, and all the risk groups. It is the base of
  // buildFromUnits.
  base: QuestionSet;
  problems: FixedPageProblem[];
  dangling: DanglingReference[];
  // The tests of the real page triggers on a question that no fixed page has. addFixedPages looks for each one in the
  // built pages.
  openTests: DanglingReference[];
  notCopied: NotCopied;
};

// A copied page. triggerTests gives each test question that the build changed. Only a trigger that never shows the page has
// one.
export type CopiedPage = { pageId: string; title: string; questions: number; source: ReferenceSource; triggerTests: { from: string; to: string }[] };

export type FixedPagesRecord = Pick<FixedPages, "problems" | "dangling" | "notCopied"> & {
  // In the order of the pages.
  pages: CopiedPage[];
  // Each real page trigger that tests a built question, because the question of the reference scheme had the same name. The
  // two questions can have different meanings.
  sameNameTests: DanglingReference[];
  // A built page and a fixed page with the same title. SchemeServe permits this: the title has no unique check in Core
  // (SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:341-472) or in the editor
  // (Mono, apps/questionseteditor/src/validations/page/index.ts:6-9). The page id identifies a page. So the build keeps
  // both titles.
  sameTitles: { title: string; builtPageId: string; fixedPageId: string }[];
};

export type FixedPagesBuild = ActurisBuild & { fixedPages: FixedPagesRecord };

// The build of the units, with the fixed pages of the reference set after the built pages.
export function buildWithFixedPages({ units, reference, choices }: Omit<BuildInput, "base"> & { reference: { source: ReferenceSource; set: QuestionSet } }): FixedPagesBuild {
  const fixed = selectFixedPages(reference.set);
  return addFixedPages(buildFromUnits({ units, base: fixed.base, choices }), fixed, reference.source);
}

export function selectFixedPages(reference: QuestionSet): FixedPages {
  const problems: FixedPageProblem[] = [];
  const pages = FIXED_PAGE_TITLES.flatMap((title): QuestionPage[] => {
    const found = reference.questionPages.filter((page) => page.pageTitle === title);
    if (found.length === 1) return found;
    problems.push(
      found.length === 0
        ? { kind: "page-missing", title, message: `The reference scheme has no page "${title}". Assist did not copy it.` }
        : { kind: "page-repeated", title, message: `The reference scheme has ${found.length} pages with the title "${title}". Assist copied none of them.` },
    );
    return [];
  });
  const pageIds = new Set(pages.map((page) => page.questionPageId));
  const base = structuredClone({ ...reference, questionPages: pages, pageTriggers: reference.pageTriggers.filter((trigger) => pageIds.has(trigger.pageName)) });

  const others = reference.questionPages.filter((page) => !pages.includes(page));
  const premises = others.flatMap(premisesOf);
  if (premises.length === 0) problems.push({ kind: "no-premises", message: "The reference scheme has no premises MultiPage. Assist cannot list its product columns and charges." });
  const notCopied = { pages: others.map((page) => ({ pageId: page.questionPageId ?? "", title: page.pageTitle ?? "", questions: page.questions.length })), premises };
  return { base, problems, dangling: danglingReferences(base, reference), openTests: openTests(base, reference), notCopied };
}

// Add the fixed pages to a build. The build must have fixed.base as its base, so that no built name or page id clashes.
// clashingUnits checks that. The unit of a name that clashes is failed, and a failed unit blocks the import.
export function addFixedPages(built: ActurisBuild, fixed: FixedPages, source: ReferenceSource): FixedPagesBuild {
  const problems = [...fixed.problems];
  // The build changes the test questions of some triggers, so it needs a copy. The caller can use fixed again.
  const copied = structuredClone(fixed.base);
  const target = triggerQuestion(built);
  if (target === undefined && copied.pageTriggers.some(neverShows)) {
    problems.push({ kind: "no-trigger-question", message: 'No built question of "Client Details" can take the triggers that hide the copied pages. The triggers keep the question of the reference scheme.' });
  }
  const pages = copied.questionPages.map((page): CopiedPage => {
    const triggers = copied.pageTriggers.filter((trigger) => trigger.pageName === page.questionPageId);
    const title = page.pageTitle ?? "";
    if (!staysHidden(page, triggers)) problems.push({ kind: "page-can-show", title, message: `The copied page "${title}" can show on a quote. No trigger hides it for each answer.` });
    const triggerTests = target === undefined ? [] : triggers.filter(neverShows).flatMap((trigger) => trigger.rules.map((rule) => pointAt(rule, target)));
    return { pageId: page.questionPageId ?? "", title, questions: page.questions.length, source, triggerTests };
  });

  const builtNames = namesOf(built.set);
  const dangling = [...fixed.dangling, ...fixed.openTests.filter(({ name }) => !builtNames.has(name))];
  const sameNameTests = fixed.openTests.filter(({ name }) => builtNames.has(name));

  const clashes = clashingUnits(built, takenNames(fixed.base));
  const records = built.records.map((record): UnitRecord => {
    const name = clashes.get(record.unitId);
    return name === undefined ? record : { unitId: record.unitId, state: "failed", reason: `The name ${name} clashes with a name of a page that Assist copied from the reference scheme.` };
  });

  const set: QuestionSet = {
    ...built.set,
    questionPages: [...built.set.questionPages, ...copied.questionPages],
    pageTriggers: [...built.set.pageTriggers, ...copied.pageTriggers],
  };
  const sameTitles = built.set.questionPages.flatMap((page) =>
    pages.filter((item) => titleKey(item.title) === titleKey(page.pageTitle)).map((item) => ({ title: page.pageTitle ?? "", builtPageId: page.questionPageId ?? "", fixedPageId: item.pageId })),
  );
  return { ...built, set, records, size: sizeOf(set), fixedPages: { pages, problems, dangling, notCopied: fixed.notCopied, sameNameTests, sameTitles } };
}

function titleKey(title: string | null): string {
  return (title ?? "").trim().toLowerCase();
}

// The question that the triggers that never show a page test: the first question of "Client Details" that holds one text answer and is on
// for each quote type. The section of the top part has a path of one name.
function triggerQuestion(built: ActurisBuild): string | undefined {
  const pageIds = new Set(built.sections.filter((section) => section.path.length === 1).map((section) => section.pageId));
  const questions = built.set.questionPages.filter((page) => pageIds.has(page.questionPageId ?? "")).flatMap((page) => page.questions);
  const usable = questions.filter((question) => question.showOnFirstPremiumQuote && question.showOnMtaQuote && question.showOnRenewalQuote);
  const found = usable.find((question) => question.controlType === "Text") ?? usable.find((question) => question.controlType === "DropDown");
  return found?.formName ?? undefined;
}

function pointAt(rule: Rule, target: string): { from: string; to: string } {
  const from = rule.testQuestionName ?? "";
  rule.testQuestionName = target;
  return { from, to: target };
}

// The test value of the underwriters for a page that never shows. The reference scheme has it with and without a space.
const NEVER_SHOW = /^\s*never\s?show\s*$/i;

// True when the page is off for each quote type, or when one of its triggers never shows it. IVS is
// SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs. Core evaluates the triggers of a page in turn
// (IVS:308-311). When one of them hides the page, each later trigger gives "not visible" and reads no rule (IVS:329-335).
// So the order of the triggers has no effect. A Show trigger hides the page when one of its rules does not match (IVS:361-376).
function staysHidden(page: QuestionPage, triggers: readonly PageTrigger[]): boolean {
  if (!page.showOnFirstPremiumQuote && !page.showOnMtaQuote && !page.showOnRenewalQuote) return true;
  return triggers.some(neverShows);
}

// True for a trigger that never shows its page, for each answer of each question that it tests.
export function neverShows(trigger: PageTrigger): boolean {
  return trigger.action === "Show" && trigger.rules.some((rule) => rule.testType === "EQUAL" && rule.testValueType === "String" && NEVER_SHOW.test(rule.testValue ?? ""));
}

// Each test of a real page trigger on a question that no fixed page has.
function openTests(base: QuestionSet, reference: QuestionSet): DanglingReference[] {
  const own = namesOf(base);
  const source = namesOf(reference);
  const titles = new Map(base.questionPages.map((page) => [page.questionPageId, page.pageTitle ?? ""]));
  return base.pageTriggers.filter((trigger) => !neverShows(trigger)).flatMap((trigger) =>
    trigger.rules.flatMap(({ testQuestionName: name }): DanglingReference[] =>
      !name || own.has(name) ? [] : [{ pageId: trigger.pageName ?? "", pageTitle: titles.get(trigger.pageName) ?? "", place: "page-trigger-test", name, question: null, inReference: source.has(name) }],
    ),
  );
}

// The units whose built name is also a name of a copied page, each with the name.
// With fixed.base as the base of the build, the build takes none of these names. This check is for a build with another base,
// and for a name that did not come from the build.
function clashingUnits(built: ActurisBuild, copied: NameSet): Map<string, string> {
  const clashes = new Map<string, string>();
  const fail = (unitIds: readonly string[], name: string) => {
    for (const unitId of unitIds) if (!clashes.has(unitId)) clashes.set(unitId, name);
  };
  for (const entry of buildNameIndex(built.set).entries) {
    if (!copied.has(entry.name)) continue;
    const question = built.set.questionPages[entry.pageIndex].questions[entry.questionIndex];
    const column = entry.columnIndex === null ? undefined : question.columns[entry.columnIndex].formName;
    const items = built.items.filter((item) =>
      item.pageId === entry.pageId && (column === undefined ? item.multiPage === undefined && item.formName === question.formName : item.multiPage === question.formName && item.formName === column),
    );
    for (const item of items) fail(item.unitIds, entry.name);
    if (column === undefined) for (const part of built.parts) if (part.built && part.pageId === entry.pageId) fail(builtUnits(built, part.pageId), entry.name);
  }
  for (const part of built.parts) {
    const name = rowCountNames(part.systemId.value).find((item) => copied.has(item));
    if (part.built && name !== undefined) fail(builtUnits(built, part.pageId), name);
  }
  return clashes;
}

// The units of the columns of the MultiPage on a page. A MultiPage is the only question on its page.
function builtUnits(built: ActurisBuild, pageId: string): string[] {
  return built.items.filter((item) => item.pageId === pageId && item.multiPage !== undefined).flatMap((item) => item.unitIds);
}

// Each reference of the fixed pages to a name that they do not have. base is the reference set with the fixed pages only.
// - The test question of a page trigger is not in the list. The build changes it, or openTests gives it.
// - A source column of a charge is not in the list. It names a column of its own question, or it is "setInRatingFile"
//   (SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/TemplateParser.cs:529).
// - A risk group is not in the list, because the build copies them all. A risk group names no question.
// - Core uses a default as it is (SchemeServe.QuoteApi/DAL/ValidationData.cs:243-294). So a default names a question only
//   in a token "[<name>]". A text with a token counts when the token names a question that the build does not copy.
//
// Limit of the tokens: the Core source does not resolve a token in a text of a question set, so it does not show how the
// quote screens read one. Core decodes the entities of a question text, a column text, and their info texts on each read
// (SER:641, :672, :784, :786, where SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs). So a token
// that entities write there becomes a plain token, and the list has it. Core removes no tag, so a token that HTML splits,
// such as "[<b>Name</b>]", is not in the list.
function danglingReferences(base: QuestionSet, reference: QuestionSet): DanglingReference[] {
  const own = namesOf(base);
  const ownColumns = columnNames(base.questionPages);
  const source = namesOf(reference);
  const sourceColumns = columnNames(reference.questionPages);
  const missing = reference.questionPages.flatMap((page) => page.questions.flatMap((question) => (question.formName === null || own.has(question.formName) ? [] : [question.formName])));
  const missingNames = new NameSet(missing);

  return base.questionPages.flatMap((page) => {
    const found: DanglingReference[] = [];
    const on = { pageId: page.questionPageId ?? "", pageTitle: page.pageTitle ?? "" };
    const text = (value: unknown, question: string | null, path: string[]): void => {
      if (typeof value === "string") {
        const read = DECODED_FIELDS.has(path[path.length - 1]) ? decodeEntities(value) : value;
        if (!read.includes("[")) return;
        for (const token of textTokenPositions(reference, missing, read)) found.push({ ...on, place: "text", name: token.text, question, field: path.join("."), inReference: true });
      } else if (typeof value === "object" && value !== null) {
        for (const [key, item] of Object.entries(value)) text(item, question, [...path, key]);
      }
    };
    // A column can have the own form name of a question that the build does not copy. So the own form name of a column
    // counts only in these places:
    // - The target of a question trigger and the test of a validator, for a column of the same page. Core's read keeps such
    //   a trigger or validator (SER:289-368).
    // - The test of a question trigger, for a column of each copied page, when no question that is not copied has the name.
    //   The quote changes the name to "<question>_<column>" (SchemeServe.QuoteApi/DAL/ValidationData.cs:792-804).
    const pageColumns = columnNames([page]);
    const isColumn = (place: SetReferencePlace, name: string) =>
      ((place === "trigger-target" || place === "validator-test") && pageColumns.has(name)) || (place === "trigger-test" && ownColumns.has(name) && !missingNames.has(name));
    const pageTriggers = base.pageTriggers.filter((trigger) => trigger.pageName === page.questionPageId);
    // mapSetReferences writes the same names back to base, which is a copy of the reference.
    mapSetReferences({ ...base, questionPages: [page], pageTriggers }, ({ place, name, questionIndex }: SetReference) => {
      if (place !== "page-trigger-test" && place !== "cover-source-column" && !own.has(name) && !isColumn(place, name)) {
        found.push({ ...on, place, name, question: questionIndex === null ? null : (page.questions[questionIndex].formName ?? null), inReference: source.has(name) || sourceColumns.has(name) });
      }
      return name;
    });
    const { questions, ...settings } = page;
    text(settings, null, []);
    for (const question of questions) text(question, question.formName, []);
    return found;
  });
}

// The fields of a question and of a column whose entities Core decodes on each read.
const DECODED_FIELDS: ReadonlySet<string> = new Set(["text", "infoText"]);

// The names of the answers of a set: each name of the name index, the names of the calculation page, and the row counts.
function namesOf(set: QuestionSet): NameSet {
  const index = buildNameIndex(set);
  const names = new NameSet([...index.entries, ...index.addedByCore].map((entry) => entry.name));
  for (const { formName, columns } of set.questionPages.flatMap((page) => page.questions)) {
    if (columns.length > 0) for (const name of rowCountNames(formName ?? "")) names.add(name);
  }
  return names;
}

// The own form names of the columns, without the name of the question.
function columnNames(pages: readonly QuestionPage[]): NameSet {
  return new NameSet(pages.flatMap((page) => page.questions.flatMap((question) => question.columns.flatMap((column) => (column.formName === null ? [] : [column.formName])))));
}

// The premises MultiPages of a page: the key question is an Address, as multipage-key-question gives.
function premisesOf(page: QuestionPage): ReferencePremises[] {
  return page.questions
    .filter((question) => question.controlType === "MultiPage" && question.columns.some((column) => column.key === true && column.controlType === "Address"))
    .map((question) => {
      const columns = productColumns(question);
      return {
        pageId: page.questionPageId ?? "",
        pageTitle: page.pageTitle ?? "",
        multiPage: question.formName ?? "",
        columns: columns.map(({ formName, text, controlType }) => ({ formName: formName ?? "", text: text ?? "", controlType })),
        charges: question.charges.map(({ formName, name, riskGroup }) => ({ formName: formName ?? "", name: name ?? "", riskGroup })),
        otherColumns: question.columns.length - columns.length,
      };
    });
}

// The columns that Acturis does not ask. The set has no mark for them, so this rule reads their place: Acturis sends no
// Title, so a Title starts a group of product columns. A group before the key question ends at the first Text or at the
// key question. A group after it goes to the end of the MultiPage.
function productColumns(question: Question): Question["columns"] {
  const key = question.columns.findIndex((column) => column.key === true);
  let inGroup = false;
  return question.columns.filter((column, index) => {
    if (column.controlType === "Title") inGroup = true;
    else if (index === key || (index < key && column.controlType === "Text")) inGroup = false;
    return inGroup;
  });
}
