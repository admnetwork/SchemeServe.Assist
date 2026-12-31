import { plainText } from "../change/system-id-references";
import { isNumberControl } from "../ingest/check-mapping";
import type { Destination, MappedValue } from "../ingest/facts";
import { upper } from "../ingest/rule-match";
import { quoteScope, type QuoteType, type ScopedQuestion } from "../ingest/set-behaviour";
import { compositeSuffixes, DATE_TYPES, parseControlType } from "../question-set/control-types";
import { choiceOptionsOf, rowName } from "../quote/quote-answers";
import { answerGuard } from "./held-values";
import type { GeneratorData, MadeSet } from "./make-sets";
import { isDate } from "./values";

// The answers of a made-up set as the units of its presentation (slice 13 Task 38). Each unit is a part of one page of the
// question set. The sections go to the model, so they hold no value that a person typed and no value that can be a secret.

export type ItemKind = "date" | "number" | "yes-no" | "text";
export const ITEM_KINDS: readonly ItemKind[] = ["date", "number", "yes-no", "text"];

export type SubmissionItem = {
  // "a<n>", from code.
  id: string;
  // The words of the question. No two questions of a plan have the same words, except the rows of one column.
  label: string;
  kind: ItemKind;
  unit: "money" | "percent" | "plain";
  // One value, or the values of the parts of a question with parts, such as a name, in order.
  values: string[];
  // The options of a list. The proof uses them. They do not go to the model.
  options: readonly string[];
  // The table and the number of the row, from 1.
  row: { table: string; number: number } | null;
  // Where the answer belongs, and the value that the request sends, for the check of the ingestion (Task 39). It does not go
  // to the model.
  target: { destination: Destination; value: MappedValue };
};

export type SubmissionSection = { title: string; items: SubmissionItem[] };

export type SubmissionPlan = {
  sections: SubmissionSection[];
  // The answers that hold a value that a person typed. Code writes them, and they never go to the model.
  typed: SubmissionItem[];
  // The names of the answers that can hold a secret. The document does not have them.
  withheld: string[];
};

// The most answers of one section. No number is set. Measured on 2026-12-25 (docs/model-results.md, pnpm eval:submission
// --section-items): one section for each page costs about half as much as sections of 20, and it leaves out no answer. A
// section for each page has a reason of its own: the sections run at the same time, and code proves each
// section alone. The rows of one table stay together, so a long table gives a larger section than the number.
export const MAX_SECTION_ITEMS = Number.POSITIVE_INFINITY;

const words = (name: string) => name.replace(/_/g, " ").replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2").trim();
const plain = (text: string | null | undefined) => plainText(text ?? "").replace(/\s+/gu, " ").trim();

function kindOf(type: string | null, value: string): Pick<SubmissionItem, "kind" | "unit"> {
  const control = parseControlType(type);
  if (control === "CheckBox" || /^(?:yes|no)$/i.test(value.trim())) return { kind: "yes-no", unit: "plain" };
  if (isDate(value) && (control === null || DATE_TYPES.includes(control) || control === "Text")) return { kind: "date", unit: "plain" };
  const unit = control === "Money" ? "money" : control === "Percentage" || control === "PercentageOfCover" ? "percent" : "plain";
  // A number that starts with 0, such as a tax office, is a text. So is a long one, such as a phone number.
  if (/^-?(?:0|[1-9]\d{0,11})(?:\.\d+)?$/.test(value.trim()) || (isNumberControl(type) && Number.isFinite(Number(value)))) return { kind: "number", unit };
  return { kind: "text", unit: "plain" };
}

type Draft = Omit<SubmissionItem, "id"> & { page: string; name: string; typed: boolean };

export function submissionPlan(data: Pick<GeneratorData, "set" | "rules" | "lookups">, made: Pick<MadeSet, "answers">, request: { quoteType: QuoteType; fixed?: Record<string, string> }, maxItems = MAX_SECTION_ITEMS): SubmissionPlan {
  const scope = quoteScope(data.set, request.quoteType);
  const { shown, isHeldText } = answerGuard(data);
  // The words of a question set go to the model too. A text that has a held value of the scheme gives its system id only.
  const clean = (text: string | null | undefined) => (isHeldText(plain(text)) ? "" : plain(text));
  // The question and the part of each answer name with no row.
  const known = new Map<string, { scoped: ScopedQuestion; part: string | null }>();
  for (const scoped of scope.questions) {
    // Core gives no part names for this type (control-types.ts), and the check of Core reads these two.
    const isEmail = parseControlType(scoped.controlType) === "Client.EmailAndPassword";
    for (const suffix of isEmail ? ["Email", "ConfirmEmail"] : compositeSuffixes(scoped.controlType)) known.set(upper(`${scoped.name}_${suffix}`), { scoped, part: suffix });
    known.set(upper(scoped.name), { scoped, part: null });
  }
  const options = choiceOptionsOf(data.set, data.lookups);
  const fixed = new Set(Object.keys(request.fixed ?? {}).map((name) => upper(rowName(name))));

  // Two tables with the same words get their system ids too.
  const tableText = (parent: string) => clean(scope.questions.find((scoped) => scoped.parent === parent)?.question.text) || words(parent);
  const tableTexts = [...scope.multiRow.keys()].map(tableText);
  const tableName = (parent: string) => (tableTexts.filter((text) => text === tableText(parent)).length > 1 ? `${tableText(parent)} (${words(parent)})` : tableText(parent));

  const drafts = new Map<string, Draft>();
  const withheld: string[] = [];
  for (const { questionName, value } of made.answers.answers) {
    if (value.trim() === "") continue;
    const row = /_Row#(\d+)$/i.exec(questionName);
    const base = row === null ? questionName : questionName.slice(0, row.index);
    const { scoped, part } = known.get(upper(base)) ?? { scoped: undefined, part: null };
    const text = shown(questionName, value);
    if (text !== value) {
      withheld.push(questionName);
      continue;
    }
    const isTyped = fixed.has(upper(questionName));
    const key = `${upper(scoped?.name ?? base)}|${row?.[1] ?? ""}`;
    const draft = drafts.get(key);
    if (draft && part !== null) {
      draft.target = { ...draft.target, value: { ...(draft.target.value as Record<string, string>), [part]: value } };
      // An email question can send its value two times.
      if (!draft.values.includes(value)) draft.values.push(value);
      draft.typed ||= isTyped;
      continue;
    }
    const type = scoped?.controlType ?? null;
    const own = part === null ? kindOf(type, value) : ({ kind: "text", unit: "plain" } as const);
    const table = scoped?.parent ? tableName(scoped.parent) : null;
    drafts.set(key, {
      ...own,
      label: clean(scoped?.column ? scoped.column.text : scoped?.question.text) || words(scoped?.column?.formName ?? scoped?.name ?? base),
      name: words(scoped?.column?.formName ?? scoped?.name ?? base),
      values: [own.kind === "yes-no" ? (/^no$/i.test(value.trim()) ? "No" : "Yes") : value.replace(/\s+/gu, " ").trim()],
      options: own.kind === "text" && part === null ? (options.get((scoped?.name ?? "").toLowerCase()) ?? []) : [],
      target: {
        destination: scoped?.column && scoped.parent !== null ? { kind: "cell", table: scoped.parent, column: scoped.column.formName ?? "", row: Number(row?.[1] ?? 0) } : { kind: "question", name: scoped?.name ?? base },
        value: part === null ? value : { [part]: value },
      },
      row: table === null ? null : { table, number: Number(row?.[1] ?? 0) + 1 },
      page: scoped?.pageId ?? "",
      typed: isTyped,
    });
  }

  const all = [...drafts.values()];
  // Two questions with the same words get their system ids too, so that a reader can tell them apart.
  const uses = new Map<string, Set<string>>();
  const labelKey = ({ label, row }: Draft) => upper(`${row?.table ?? ""}|${label}`);
  for (const draft of all) uses.set(labelKey(draft), (uses.get(labelKey(draft)) ?? new Set()).add(draft.name));
  const labels = new Map(all.map((draft) => [draft, uses.get(labelKey(draft))!.size > 1 ? `${draft.label} (${draft.name})` : draft.label]));
  const itemOf = (draft: Draft, index: number): SubmissionItem => {
    const { page: _page, name: _name, typed: _typed, ...item } = draft;
    return { id: `a${index + 1}`, ...item, label: labels.get(draft)! };
  };
  const items = all.map((draft, index) => ({ draft, item: itemOf(draft, index) }));

  const sections: SubmissionSection[] = [];
  for (const { questionPageId, pageTitle } of scope.pages) {
    const title = clean(pageTitle) || words(questionPageId ?? "") || "Details";
    const own = items.filter(({ draft }) => !draft.typed && draft.page === (questionPageId ?? "")).map(({ item }) => item);
    // A group is one answer, or all the rows of one table.
    const groups: SubmissionItem[][] = [];
    for (const item of own) {
      const last = groups.at(-1);
      if (item.row !== null && last?.[0]?.row?.table === item.row.table) last.push(item);
      else groups.push([item]);
    }
    const parts: SubmissionItem[][] = [];
    for (const group of groups) {
      const last = parts.at(-1);
      if (last !== undefined && last.length + group.length <= maxItems) last.push(...group);
      else parts.push([...group]);
    }
    parts.forEach((part, index) => sections.push({ title: parts.length > 1 ? `${title}, part ${index + 1}` : title, items: part }));
  }
  const placed = new Set(sections.flatMap((section) => section.items));
  const rest = items.filter(({ draft, item }) => !draft.typed && !placed.has(item)).map(({ item }) => item);
  if (rest.length > 0) sections.push({ title: "Other details", items: rest });
  return { sections, typed: items.filter(({ draft }) => draft.typed).map(({ item }) => item), withheld };
}
