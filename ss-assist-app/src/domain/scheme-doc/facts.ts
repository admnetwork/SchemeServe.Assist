import type { RatingEntry } from "../bundle/rating-lookups";
import { lookupIdsOfSet } from "../bundle/scheme";
import { itemNameHead, questionNamesOf, type RatingRead } from "../change/rating-names";
import { counted } from "../chat/index-text";
import { failureText, NO_VERSION } from "../chat/tools/common";
import { ENDORSEMENT_LEFT_OUT, ENDORSEMENT_USE, endorsementItem, ratingOf, ratingRows, ratingScope } from "../chat/tools/library";
import { LEFT_OUT, questionPages } from "../chat/tools/question-set";
import { ruleLine, rulePartsOf, scopeOf } from "../chat/tools/rules";
import type { ReadResult, ToolFailure } from "../chat/tool";
import { safeRule, safeTestValue, withheldType } from "../chat/withheld";
import { noteOf, noteState, type SchemeItems } from "../notes/items";
import { foldKey, itemKey, NOTE_KINDS, type Note } from "../notes/note";
import { noteIssueText, readNotes } from "../notes/table";
import { findUnknownFields, parseQuestionSet } from "../question-set/parse";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import { summarizeQuestionSet } from "../question-set/summary";
import type { QuestionSet, Rule as TriggerRule } from "../question-set/types";
import { insurerLabel } from "../rules/insurer-label";
import { parseRules, type ParsedRules } from "../rules/parse";
import { choiceQuestionNames, questionTextIndex } from "../rules/question-text";
import { NO_DELETED_MARKER } from "../rules/readings";
import type { Rule } from "../rules/types";
import { rulesInViewOrder } from "../rules/view-groups";
import type { QuestionTexts } from "../rules/words";
import { sourceKey, type Fact, type FactReads, type FactSource, type Gap, type InternalReason, type LeftOut, type Mark, type PartName, type RatingFactor, type SchemeFacts, type TriggerCondition } from "./types";

// One ordered set of facts for a scheme (slice 13 Task 30). Pure functions: src/ui/scheme-doc/read-facts.ts makes the reads.
// The facts come from code only. They use the same functions as the read tools of the chat, so a fact and an answer of the
// chat agree, and the rule that holds back a credential is the same one (chat/withheld.ts).
// Each part that is not in the facts is in gaps (Assist did not read it) or in leftOut (Assist leaves it out on purpose).

type PlainText = (html: string) => string;

// The parts that build the result. Each step below adds to them.
type Made = { gaps: Gap[]; leftOut: LeftOut[]; cautions: string[]; counts: Record<PartName, number | null> };

const isInsurerId = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

// The mark of an item from its insurer id. 0 is any insurer. Another value that is not an id is not known.
function markOf(insurerId: unknown, internal?: InternalReason): Mark {
  if (insurerId !== 0 && !isInsurerId(insurerId)) return { insurer: "unknown", internal: internal ?? "unknown" };
  return { insurer: insurerId === 0 ? "any" : insurerId, ...(internal ? { internal } : {}) };
}

const ANY: Mark = { insurer: "any" };
const UNKNOWN: Mark = { insurer: "unknown", internal: "unknown" };

const NOT_LIST = "SchemeServe sent a form that Assist does not expect.";
const notRead = (what: string, failure: ToolFailure): string => `Assist could not read ${what} (${failureText(failure)}).`;
const present = <T>(value: T | null): value is T => value !== null;
const byId = (a: number, b: number) => a - b;

function parsedSet(read: ReadResult<unknown>): QuestionSet | null {
  const parsed = read.ok ? parseQuestionSet(read.data) : undefined;
  return parsed?.ok ? parsed.set : null;
}

// Core reads the parts of a rule with no ORDER BY (../SchemeServe.Core at 8274e3ec7, RulesApi/DAL/RulesDb.cs:209-228, :247-264). So
// the facts sort them by id. Undefined when SchemeServe did not send a list.
function rulesOf(raw: unknown): ParsedRules | undefined {
  if (!Array.isArray(raw)) return undefined;
  const { rules, problems } = parseRules(raw);
  const sorted = <Item extends { parameters: Rule["conditions"][number]["parameters"] }>(items: readonly Item[], id: (item: Item) => number): Item[] =>
    items.map((item) => ({ ...item, parameters: [...item.parameters].sort((a, b) => a.parameterValueId - b.parameterValueId) })).sort((a, b) => id(a) - id(b));
  return {
    problems,
    rules: rules.map((rule) => ({ ...rule, conditions: sorted(rule.conditions, (item) => item.conditionId), actions: sorted(rule.actions, (item) => item.actionId) })),
  };
}

const itemsOf = <T>(read: ReadResult<Readonly<{ items: readonly T[] }>>): readonly T[] => (read.ok ? read.data.items : []);

// The insurers that an item of the scheme names and that are not in the list of the scheme, from low to high. The reader
// reads the name of each one by its id.
export function insurersToRead(reads: Omit<FactReads, "otherInsurers" | "ratingRecords" | "notes">): number[] {
  const groups = parsedSet(reads.questionSet)?.riskGroups ?? [];
  const named: unknown[] = [
    ...((reads.rules.ok ? rulesOf(reads.rules.data)?.rules : undefined) ?? []).map(({ insurerId }) => insurerId),
    ...itemsOf(reads.endorsements).map(({ insurerId }) => insurerId),
    ...itemsOf(reads.documents).map(({ insurerId }) => insurerId),
    ...(reads.ratings.ok ? reads.ratings.data : []).map(({ insurerId }) => insurerId),
    ...groups.flatMap(({ defaultInsurer, modifiers }) => [defaultInsurer, ...modifiers.flatMap(({ insurerValues }) => (insurerValues ?? []).map(({ insurerId }) => insurerId))]),
  ];
  const known = new Set(reads.insurers.ok ? reads.insurers.data.map(({ insurerId }) => insurerId) : []);
  return [...new Set(named.filter(isInsurerId))].filter((id) => !known.has(id)).sort(byId);
}

function insurerFacts({ insurers, otherInsurers }: FactReads, made: Made): { facts: Fact[]; names: ReadonlyMap<number, string> } {
  const names = new Map<number, string>();
  const facts: Fact[] = [];
  const add = (insurerId: number, name: string, onScheme: boolean) => {
    const source = { kind: "insurer", id: String(insurerId) } as const;
    if (name.trim() !== "") names.set(insurerId, name);
    else made.gaps.push({ part: "insurers", source, text: `SchemeServe gave no name for insurer ${insurerId}. Its items show the id.` });
    facts.push({ kind: "insurer", source, mark: markOf(insurerId), data: { insurerId, name: names.get(insurerId) ?? null, onScheme } });
  };
  if (insurers.ok) {
    for (const { insurerId, name } of insurers.data) add(insurerId, name, true);
    made.counts.insurers = insurers.data.length;
  } else made.gaps.push({ part: "insurers", text: notRead("the insurers of the scheme", insurers) });
  for (const [id, read] of [...otherInsurers].sort(([a], [b]) => a - b)) {
    if (read.ok) {
      add(id, read.data, false);
      continue;
    }
    const source = { kind: "insurer", id: String(id) } as const;
    made.gaps.push({ part: "insurers", source, text: `${notRead(`the name of insurer ${id}`, read)} Its items show the id.` });
    facts.push({ kind: "insurer", source, mark: markOf(id), data: { insurerId: id, name: null, onScheme: false } });
  }
  return { facts, names };
}

// The question set

function triggerCondition(rule: TriggerRule, choices: ReadonlySet<string>): TriggerCondition {
  const { testQuestionName: question, testValue, testParameter, testParameterColumnIndex, testType, testValueType } = rule;
  const isChoice = question !== null && choices.has(question);
  const value = safeTestValue(question, testValue, isChoice);
  const parameter = safeTestValue(question, testParameter, isChoice);
  return {
    question,
    comparison: testType,
    value,
    valueType: testValueType,
    ...(parameter ? { parameter } : {}),
    ...(testParameterColumnIndex ? { column: testParameterColumnIndex } : {}),
    ...(value !== testValue || parameter !== testParameter ? { withheld: true as const } : {}),
  };
}

type Trigger = { action: string; rules: readonly TriggerRule[] };

function triggerFact(id: string, { action, rules }: Trigger, target: { targetKind: "question" | "page"; target: string | null; page?: string }, choices: ReadonlySet<string>): Fact {
  const hidden = rules.some(({ testValue }) => testValue === HIDDEN_TRIGGER_VALUE);
  return { kind: "trigger", source: { kind: "trigger", id }, mark: ANY, data: { action, ...target, ...(hidden ? { hidden: true as const } : {}), conditions: rules.map((rule) => triggerCondition(rule, choices)) } };
}

// The id of an item, or its place when SchemeServe gave no id.
const idOr = (id: string | null, index: number): string => id ?? `#${index + 1}`;

const basisOf = (isRate: boolean, isFee: boolean): string => (isRate ? "Rate" : isFee ? "Fee" : "Not known");

function questionCharges(question: QuestionSet["questionPages"][number]["questions"][number], source: FactSource): Fact[] {
  const items = [...question.charges.map((item) => ({ ...item, type: undefined })), ...question.modifiers.map((item) => ({ ...item, type: item.discountOrLoad ?? undefined }))];
  return items.map((item) => ({
    kind: "charge",
    source,
    mark: markOf(0, "commercial"),
    data: {
      name: item.name,
      systemId: item.formName,
      type: item.type,
      basis: item.rateOrFixedAmount ?? "Not known",
      riskGroup: item.riskGroup ?? undefined,
      value: item.defaultValue,
    },
  }));
}

function riskGroupFacts(set: QuestionSet, names: ReadonlyMap<number, string>): Fact[] {
  return set.riskGroups.flatMap((group, index): Fact[] => {
    const source = { kind: "risk-group", id: idOr(group.name, index) } as const;
    const { defaultInsurer, isAddOn, modifiers, name, reportName } = group;
    return [
      { kind: "risk-group", source, mark: ANY, data: { name, reportName: reportName ?? undefined, isAddOn } },
      ...(defaultInsurer === 0 ? [] : [{ kind: "default-insurer" as const, source, mark: markOf(defaultInsurer), data: { insurerId: defaultInsurer, insurer: insurerLabel(defaultInsurer, names) } }]),
      ...modifiers.flatMap((modifier): Fact[] => {
        const data = { name: modifier.text, systemId: modifier.formName, type: modifier.type, basis: basisOf(modifier.isRate, modifier.isFee), riskGroup: name ?? undefined };
        return [
          { kind: "charge", source, mark: markOf(0, "commercial"), data },
          ...(modifier.insurerValues ?? []).map(({ insurerId, value }): Fact => ({ kind: "charge", source, mark: markOf(insurerId, "commercial"), data: { ...data, insurer: insurerLabel(insurerId, names), value } })),
        ];
      }),
    ];
  });
}

const IN_SPEC = "The product specification and the scheme tables do not have it.";

function setFacts(set: QuestionSet, raw: unknown, names: ReadonlyMap<number, string>, plain: PlainText, made: Made): Fact[] {
  const choices = choiceQuestionNames(set);
  const text = (value: string | undefined) => (value === undefined ? undefined : plain(value));
  const facts = questionPages(set).flatMap(({ questions, ...page }, pageIndex): Fact[] => {
    const given = set.questionPages[pageIndex];
    const pageId = idOr(page.id, pageIndex);
    return [
      { kind: "page", source: { kind: "page", id: pageId }, mark: ANY, data: { ...page, title: page.title === null ? null : plain(page.title) } },
      ...questions.flatMap((question, index): Fact[] => {
        const source = { kind: "question", id: idOr(question.name, index) } as const;
        const data = {
          ...question,
          page: pageId,
          riskGroup: given.questions[index].riskGroup || undefined,
          text: question.text === null ? null : plain(question.text),
          help: text(question.help),
          info: text(question.info),
          columns: question.columns?.map((column) => ({ ...column, text: text(column.text), help: text(column.help), info: text(column.info) })),
        };
        return [{ kind: "question", source, mark: ANY, data }, ...questionCharges(given.questions[index], source)];
      }),
      ...given.questionTriggers.map((trigger, index) => triggerFact(`${pageId}/${index + 1}`, trigger, { targetKind: "question", target: trigger.targetQuestion, page: pageId }, choices)),
    ];
  });
  facts.push(...set.pageTriggers.map((trigger, index) => triggerFact(`pages/${index + 1}`, trigger, { targetKind: "page", target: trigger.pageName }, choices)), ...riskGroupFacts(set, names));

  const summary = summarizeQuestionSet(set);
  Object.assign(made.counts, { pages: summary.pages, questions: summary.questions, triggers: summary.questionTriggers + summary.pageTriggers });
  // A scheme always has the risk group Main, so an empty list means that Core gave none (checks/open-set-checks.ts).
  if (set.riskGroups.length > 0) made.counts.riskGroups = set.riskGroups.length;
  else made.gaps.push({ part: "riskGroups", text: "SchemeServe gave no risk groups. It gives them only to a user of the account that owns the scheme." });

  const controls = set.questionPages.flatMap(({ questions }) => questions).flatMap((question) => [question, ...question.columns]);
  const defaults = controls.filter(({ defaultValue, defaultChecked, defaultModifier, defaultRate, defaultResult }) => defaultValue || defaultChecked || defaultModifier || defaultRate || defaultResult).length;
  const templates = controls.filter((item) => item.privacyDocumentTemplateId || item.termsConditionsTemplateId || item.downloadDocumentTemplateId).length;
  const unknown = findUnknownFields(raw).length;
  made.leftOut.push(
    { part: "questions", what: LEFT_OUT.validators, count: summary.validators, reason: IN_SPEC },
    { part: "questions", what: LEFT_OUT.defaults, count: defaults, reason: IN_SPEC },
    { part: "questions", what: "links from a question to a document template", count: templates, reason: IN_SPEC },
    { part: "questions", what: `${LEFT_OUT.cancellation}; ${LEFT_OUT.display}; the coverage flag; the question that a percentage uses`, count: null, reason: IN_SPEC },
    ...(unknown > 0 ? [{ part: "questions" as const, what: "fields that Assist does not know", count: unknown, reason: "Assist does not know what they mean." }] : []),
  );
  const held = facts.filter((fact) => fact.kind === "trigger" && fact.data.conditions.some(({ withheld }) => withheld)).map(({ source }) => source);
  holdBack("triggers", held, made);
  return facts;
}

// Each item that lost a part to the rule of withheld.ts.
function holdBack(part: PartName, items: readonly FactSource[], { leftOut }: Made) {
  if (items.length > 0) leftOut.push({ part, what: "parameters and values that code held back", count: items.length, reason: "They can hold a password or a key, or Assist does not know the type.", items });
}

// The rules

// The actions that set a premium or a part of it. Every other action that code has no words for is not known.
const COMMERCIAL_ACTIONS: ReadonlySet<string> = new Set(["Set Rate", "Set Fee", "Set Risk Group Commission", "Set Risk Group Insurer Commission", "Set Minimum Net Premium", "Set Risk Group Minimum Net Premium"]);

function ruleReason({ conditions, actions }: ReturnType<typeof rulePartsOf>, isHeld: boolean): InternalReason | undefined {
  if (isHeld) return "withheld";
  const isCommercial = ({ type }: { type: string }) => COMMERCIAL_ACTIONS.has(type);
  if (conditions.some(({ noWords }) => noWords) || actions.some((action) => action.noWords && !isCommercial(action))) return "unknown";
  return actions.some(isCommercial) ? "commercial" : undefined;
}

function ruleFacts({ rules, problems }: ParsedRules, published: QuestionSet | null, insurerNames: ReadonlyMap<number, string>, plain: PlainText, made: Made): Fact[] {
  const questionTexts: QuestionTexts = published ? questionTextIndex(published, plain) : new Map();
  const choices = published ? choiceQuestionNames(published) : undefined;
  const held: FactSource[] = [];
  const facts = rulesInViewOrder(rules).map(({ rule, position }): Fact => {
    const safe = safeRule(rule, choices);
    const parts = rulePartsOf(safe, { questionTexts });
    const source = { kind: "rule", id: String(rule.ruleId) } as const;
    const isHeld = safe.withheld.size > 0;
    if (isHeld) held.push(source);
    return {
      kind: "rule",
      source,
      mark: markOf(rule.insurerId, ruleReason(parts, isHeld)),
      data: { ruleId: rule.ruleId, words: ruleLine(safe, { questionTexts }) ?? null, ...scopeOf(rule, { insurerNames }), position, ...(isHeld ? { withheld: true as const } : {}), ...parts },
    };
  });
  made.counts.rules = rules.length;
  for (const { ruleId, index } of problems) {
    const name = ruleId === null ? `The rule at place ${(index ?? 0) + 1} of the list` : `Rule ${ruleId}`;
    made.gaps.push({ part: "rules", text: `${name} has a form that Assist cannot read.`, ...(ruleId === null ? {} : { source: { kind: "rule", id: String(ruleId) } as const }) });
  }
  if (rules.length + problems.length === 0) made.cautions.push(emptyList("rule"));
  else made.cautions.push(NO_DELETED_MARKER.reading);
  made.leftOut.push({ part: "rules", what: "the internal ids of the conditions, actions, parameters, and types", count: null, reason: IN_SPEC });
  holdBack("rules", held, made);
  return facts;
}

// Core lists only the records of the master account of the person, so an empty list does not prove that the scheme has none:
// RulesApi/DAL/RulesDb.cs:181, EndorsementsApi/DAL/EndorsementLibsDb.cs:59, DocumentTemplatesApi/DAL/DocumentTemplateDb.cs:93,
// RatingsApi/DAL/RatingsDb.cs:92.
const emptyList = (one: string): string => `SchemeServe gave no ${one}. It gives an empty list also for a scheme of another account.`;

const notInFull = (one: string, reported: number, read: number): string => `SchemeServe reported ${counted(reported, one)}, and Assist read ${read}. The list is not complete.`;

// The libraries

function endorsementFacts({ endorsements }: FactReads, names: ReadonlyMap<number, string>, plain: PlainText, made: Made): Fact[] {
  if (!endorsements.ok) {
    made.gaps.push({ part: "endorsements", text: notRead("the endorsements", endorsements) });
    return [];
  }
  const { items, reported } = endorsements.data;
  made.counts.endorsements = items.length;
  if (items.length !== reported) made.gaps.push({ part: "endorsements", text: notInFull("endorsement", reported, items.length) });
  else if (reported === 0) made.cautions.push(emptyList("endorsement"));
  made.leftOut.push({ part: "endorsements", what: Object.values(ENDORSEMENT_LEFT_OUT).join("; "), count: null, reason: IN_SPEC });
  made.leftOut.push({ part: "endorsements", what: "the formatting, images, and links of the wording", count: null, reason: "The facts hold the wording as plain text." });
  const known = new Set(Object.keys(ENDORSEMENT_USE.endorsement).map((name) => name.toLowerCase()));
  const unknown = new Set(items.flatMap((raw) => Object.keys(raw)).filter((name) => !known.has(name.toLowerCase()))).size;
  if (unknown > 0) made.leftOut.push({ part: "endorsements", what: "fields that Assist does not know", count: unknown, reason: "Assist does not know what they mean." });
  return items.map((raw): Fact => {
    const item = endorsementItem(raw, names);
    return { kind: "endorsement", source: { kind: "endorsement", id: String(item.id) }, mark: markOf(raw.insurerId), data: { ...item, body: typeof raw.body === "string" ? plain(raw.body) : "" } };
  });
}

function documentFacts({ documents }: FactReads, names: ReadonlyMap<number, string>, made: Made): Fact[] {
  if (!documents.ok) {
    made.gaps.push({ part: "documents", text: notRead("the document templates", documents) });
    return [];
  }
  const { items, reported } = documents.data;
  made.counts.documents = items.length;
  if (items.length !== reported) made.gaps.push({ part: "documents", text: notInFull("document template", reported, items.length) });
  else if (reported === 0) made.cautions.push(emptyList("document template"));
  made.leftOut.push({ part: "documents", what: "the file and the settings of each document template", count: null, reason: "The facts hold the name and the insurer only." });
  return items.map(({ documentTemplateId: id, name, insurerId }): Fact => ({ kind: "document", source: { kind: "document", id: String(id) }, mark: markOf(insurerId), data: { id, name, insurer: insurerLabel(insurerId, names) } }));
}

// The lookups that the question set names. A lookup belongs to the account and another scheme can use it, so its insurer is not
// known.
function lookupFacts({ questionSet, lookups }: FactReads, made: Made): Fact[] {
  const ids = questionSet.ok ? lookupIdsOfSet(questionSet.data) : [];
  made.counts.lookups = ids.length;
  made.leftOut.push({ part: "lookups", what: "the columns and the rows of each lookup", count: null, reason: "A lookup belongs to the account, and it can be very large. The facts hold its name." });
  made.leftOut.push({ part: "lookups", what: "the lookups that only a rule or a rating names", count: null, reason: "The facts have the lookups that the question set names." });
  if (ids.length > 0 && !lookups.ok) made.gaps.push({ part: "lookups", text: `${notRead("the names of the lookups", lookups)} The facts have their ids.` });
  const names = new Map((lookups.ok ? lookups.data : []).map(({ dataLookupId, displayName }) => [dataLookupId, displayName]));
  return ids.map((id): Fact => {
    const source = { kind: "lookup", id: String(id) } as const;
    const name = names.get(id) || null;
    if (name === null && lookups.ok) made.gaps.push({ part: "lookups", source, text: `SchemeServe gave no name for lookup ${id}.` });
    return { kind: "lookup", source, mark: UNKNOWN, data: { id, name } };
  });
}

// The ratings

function factorsOf({ body }: RatingRead): RatingFactor[] {
  const factors = new Map<string, RatingFactor>();
  for (const row of body.tables.flatMap(({ rows }) => rows)) {
    for (const [kind, items] of [["condition", row.conditions], ["action", row.actions]] as const) {
      for (const item of items) {
        const name = itemNameHead(item.name);
        const factor: RatingFactor = withheldType(`rating ${kind}`, name) ? { kind, name, questions: [], withheld: true } : { kind, name, questions: questionNamesOf(item, kind === "condition") };
        factors.set(JSON.stringify(factor), factor);
      }
    }
  }
  return [...factors.values()];
}

function ratingFacts(reads: FactReads, names: ReadonlyMap<number, string>, made: Made): Fact[] {
  const { ratings, ratingRecords, riskGroups, scheme } = reads;
  if (!ratings.ok) {
    made.gaps.push({ part: "ratings", text: notRead("the ratings", ratings) });
    return [];
  }
  const entries = new Map<number, RatingEntry[]>();
  for (const entry of ratings.data) entries.set(entry.ratingId, [...(entries.get(entry.ratingId) ?? []), entry]);
  made.counts.ratings = entries.size;
  if (entries.size === 0) made.cautions.push(emptyList("rating"));
  made.leftOut.push({ part: "ratings", what: "the draft ratings", count: null, reason: "The facts have the live ratings only." });
  made.leftOut.push({ part: "ratings", what: "the internal ids, the column numbers, and who changed a rating", count: null, reason: IN_SPEC });
  const groups = new Map((riskGroups.ok ? riskGroups.data : []).map(({ riskGroupId, name }) => [riskGroupId, name]));
  if (!riskGroups.ok && ratings.data.some(({ riskGroupId }) => riskGroupId !== null)) made.gaps.push({ part: "ratings", text: `${notRead("the names of the risk groups", riskGroups)} The ratings show the ids.` });
  const held: FactSource[] = [];
  const facts = [...entries].sort(([a], [b]) => a - b).flatMap(([ratingId, places]): Fact[] => {
    const source = { kind: "rating", id: String(ratingId) } as const;
    const record = ratingRecords.get(ratingId) ?? ({ ok: false, kind: "not-read" } as const);
    const rating = record.ok ? ratingOf(record.data, ratingId, scheme.schemeId) : undefined;
    if (!rating) made.gaps.push({ part: "ratings", source, text: record.ok ? `Rating ${ratingId}: ${NOT_LIST}` : notRead(`rating ${ratingId}`, record) });
    const insurers = new Set([...places.map(({ insurerId }) => insurerId), ...(rating ? [rating.body.insurerId] : [])]);
    const insurerId = insurers.size === 1 ? [...insurers][0] : null;
    const { id: _id, recordType: _recordType, insurer, ...scope } = ratingScope(places[0], names, groups);
    const recordTypes = [...new Set(places.map(({ recordType }) => recordType))].sort();
    // Core refuses a rating with insurer 0 (RatingsApi/Models/Rating.cs:18), so 0 is not "any insurer" here.
    const mark = markOf(insurerId === 0 ? null : insurerId);
    const facts: Fact[] = [{ kind: "rating", source, mark, data: { ratingId, insurer, ...scope, recordTypes, factors: rating ? factorsOf(rating) : null } }];
    if (rating) {
      const rows = ratingRows(rating);
      if (rows.some(({ conditions, actions }) => [...conditions, ...actions].some((item) => "withheld" in item))) held.push(source);
      facts.push({ kind: "rating-values", source, mark: { ...mark, internal: mark.internal ?? "commercial" }, data: { ratingId, rows } });
    }
    return facts;
  });
  holdBack("ratings", held, made);
  return facts;
}

// The notes

function withNotes(reads: FactReads, facts: readonly Fact[], items: SchemeItems, isWhole: Readonly<{ rule: boolean; endorsement: boolean }>, made: Made): Fact[] {
  const { notes: read } = reads;
  if (!read.ok) {
    made.gaps.push({ part: "notes", text: notRead("the notes", read) });
    return [...facts];
  }
  if (read.data.warning !== undefined) made.cautions.push(read.data.warning);
  const table = read.data.lookup === null ? ({ ok: true, notes: [] as Note[] } as const) : readNotes(read.data.lookup);
  if (!table.ok) {
    made.gaps.push({ part: "notes", text: "Assist could not use the notes, because the table of the notes is not correct.", details: table.issues.map(noteIssueText) });
    return [...facts];
  }
  const { notes } = table;
  made.counts.notes = notes.length;

  const noted = new Map<string, Fact[]>();
  for (const fact of facts) {
    // A fact of its own for the item: a charge has the source of its question, and it takes no note.
    if (fact.kind !== fact.source.kind || !NOTE_KINDS.some((kind) => kind === fact.kind)) continue;
    const key = foldKey(sourceKey(fact.source));
    noted.set(key, [...(noted.get(key) ?? []), fact]);
  }
  const after = new Map<Fact, Fact>();
  const alone: Fact[] = [];
  for (const note of [...notes].sort((a, b) => (itemKey(a.item) < itemKey(b.item) ? -1 : 1))) {
    const found = noteState(note, items);
    const { kind } = note.item;
    const isPart = (kind === "rule" || kind === "endorsement") && !isWhole[kind];
    const state = found === "gone" && isPart ? "not-checked" : found;
    const owner = (noted.get(foldKey(itemKey(note.item))) ?? []).find(({ source }) => noteOf(notes, { kind, id: source.id }, items) === note);
    const { name, text, author, savedAt } = note;
    const fact: Fact = { kind: "note", source: owner?.source ?? note.item, mark: { insurer: owner?.mark.insurer ?? "unknown", internal: "note" }, data: { state, name, text, author, savedAt } };
    if (owner && state === "found") after.set(owner, fact);
    else alone.push(fact);
  }
  return [...facts.flatMap((fact) => [fact, after.get(fact) ?? null].filter(present)), ...alone];
}

const NO_SET: readonly PartName[] = ["pages", "questions", "triggers", "riskGroups", "lookups"];

// The facts of one scheme. plain gives the text of an HTML text, because this folder has no DOM.
export function schemeFacts(reads: FactReads, plain: PlainText): SchemeFacts {
  const { scheme, environment, readAt, questionSet, publishedSet } = reads;
  const none = { insurers: null, pages: null, questions: null, triggers: null, riskGroups: null, rules: null, endorsements: null, documents: null, lookups: null, ratings: null, notes: null };
  const made: Made = { gaps: [], leftOut: [], counts: none, cautions: [`${NO_VERSION("rules, endorsements, documents, and ratings")} The question texts in the rules come from the Published question set.`] };
  made.leftOut.push({ part: "scheme", what: "the settings of the scheme record, such as the default commission", count: null, reason: `Assist did not read them. ${IN_SPEC}` });

  const insurers = insurerFacts(reads, made);
  const { names } = insurers;
  const set = parsedSet(questionSet);
  const setFactList = set && questionSet.ok ? setFacts(set, questionSet.data, names, plain, made) : [];
  if (set === null) {
    const why = questionSet.ok ? `Assist could not read the question set. ${NOT_LIST}` : notRead("the question set", questionSet);
    for (const part of NO_SET) made.gaps.push({ part, text: why });
  }

  const rules = reads.rules.ok ? rulesOf(reads.rules.data) : undefined;
  if (!rules) made.gaps.push({ part: "rules", text: reads.rules.ok ? `Assist could not read the rules. ${NOT_LIST}` : notRead("the rules", reads.rules) });
  const published = parsedSet(publishedSet);
  if (rules && published === null) {
    const why = publishedSet.ok ? `Assist could not read the Published question set. ${NOT_LIST}` : notRead("the Published question set", publishedSet);
    made.gaps.push({ part: "rules", text: `${why} The rules show the system ids and not the question texts.` });
  }

  const { questionSetId } = set ?? {};
  const facts: Fact[] = [
    { kind: "scheme", source: { kind: "scheme", id: String(scheme.schemeId) }, mark: ANY, data: { schemeId: scheme.schemeId, name: scheme.name, version: scheme.version, ...(questionSetId ? { questionSetId } : {}) } },
    ...insurers.facts,
    ...setFactList,
    ...(rules ? ruleFacts(rules, published, names, plain, made) : []),
    ...endorsementFacts(reads, names, plain, made),
    ...documentFacts(reads, names, made),
    ...(set ? lookupFacts(reads, made) : []),
    ...ratingFacts(reads, names, made),
  ];

  const library = reads.endorsements.ok ? reads.endorsements.data : null;
  const items: SchemeItems = {
    schemeId: scheme.schemeId,
    set,
    ruleIds: rules ? rules.rules.map(({ ruleId }) => ruleId) : null,
    endorsementIds: library ? library.items.map(({ endorsementLibId }) => endorsementLibId as number) : null,
  };
  const isWhole = { rule: rules?.problems.length === 0, endorsement: library !== null && library.items.length === library.reported };
  return { scheme, environment, readAt, facts: withNotes(reads, facts, items, isWhole, made), ...made };
}
