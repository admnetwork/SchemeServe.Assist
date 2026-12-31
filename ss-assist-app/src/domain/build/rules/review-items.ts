import type { QuestionSet } from "../../question-set/types";
import { oncePer } from "../once-per-source";
import { amountReader, hasTime, isTimeTitle, timedSentences, validAmounts, type TimedSentence, type ChosenAmounts, type OpenAmount } from "./which-amount";
import { ruleTexts } from "../../rules/question-text";
import { ruleQuoteFinder } from "./row-quote";
import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { compareUnits, isUnnamed, itemOf, sourcesOf, type ComparedItem, type ItemPair, type ItemSource } from "./compare";
import type { BuiltEndorsement, RefusedEndorsement, SpecEndorsements } from "./endorsement-record";
import type { MatchedUnit, ProposedNumber, WrongResult } from "./match";
import type { Opposite } from "./opposite";
import type { DoubtfulNumber } from "./quote-numbers";
import { pagesOfSection, type PicturePage } from "./review-signs";
import type { ReviewChoices } from "./review-choice";
import type { UntestedKind } from "./result";
import { typedEndorsement, wordingKey, type TypedWording } from "./typed-wording";
import { specUnits, type SpecUnit } from "./units";
import { numbersIn } from "./quote-numbers";

// The items of the review before their states (slice 18 Task 8a): the compared results, the endorsement records, the faults, and the units
// that are not complete. Each unit with none of them has no rule.

// - rule: a referral, a decline, or a trigger of an endorsement.
// - warning: a warning, which becomes a question (warning-questions.ts).
// - endorsement: a record. refused: a row that code refused. no-record: the model found an endorsement, and no row gives its record.
// - fault: a result with a fault.
// - unit: the unit itself, because its results are not complete or not known.
export type ItemKind = "rule" | "warning" | "endorsement" | "refused" | "no-record" | "fault" | "unit";
// Why an item is not built. warning: a question cannot have the condition of the warning. For a unit:
// - waiting: a call is necessary or in progress. failed: its call failed.
// - unread: a text about the endorsements that gave no record and no result.
export type NotBuiltReason = "refused" | "no-record" | "fault" | "waiting" | "failed" | "unread";

// One text of the specification that an item comes from.
// - key: the id with the content. A choice of the person belongs to it (review-choice.ts).
// - decides: false for a result that only repeats an endorsement record, and for a covered one.
// - isCovered: true for a narrower rule that is inside the rule of the item (compare.ts). It comes back as its own item when the wider rule
//   goes away.
// - isUnnamed: true for a trigger whose text names no endorsement. When it is covered, Assist took the endorsement of the item because of the
//   conditions, so the view must say so.
// - lacksAction: the text does not say to refer or to decline. Then the kind of the rule can be the choice of the person.
// - isOneCover: the model gave a decline, and the text can stop only one cover (one-cover.ts). The person chooses the action, as for lacksAction.
// - asksDate: a condition has an age or a period, and the text does not say up to which date it counts.
// - amounts: the amounts of the rule that fit two or more questions, because the text does not say which one it means. chosenAmounts: the
//   questions that the person chose for them, without a question that is not in the set now.
// - lead: the sentence above the list of an item, because it can say what to do with the item.
// - proposed: the number that Assist took from the text (match.ts). doubtful: the numbers of the model that the text does not have.
// - reason, authorityLevel: those of the result of this source. authorityLevel is null when the specification gives none.
// - quote: the place of the words in the text of the unit, or null for the whole unit.
// - openLines: the lines of the unit that no rule uses. pages: the pages of its section that the model read from a picture.
export type ReviewSource = {
  id: string;
  key: string;
  unitId: string;
  unit: SpecUnit;
  decides: boolean;
  isCovered: boolean;
  isUnnamed: boolean;
  lead: string | null;
  lacksAction: boolean;
  isOneCover: boolean;
  asksDate: boolean;
  amounts: OpenAmount[];
  chosenAmounts: ChosenAmounts;
  proposed: ProposedNumber | null;
  doubtful: DoubtfulNumber[];
  quote: { start: number; end: number } | null;
  reference: string | null;
  untested: string | null;
  untestedKinds: UntestedKind[];
  reason: string | null;
  authorityLevel: number | null;
  openLines: string[];
  pages: number[];
};

// - missing: the model gave no result that code can read, so the person must read the unit.
// - parts: the keys of the sources of the whole item, for a part of a divided one.
// - typed, wordingFor: the wording that the person gave for this endorsement, and the name that the specification has for it.
// - near: the endorsements that a trigger with no endorsement can mean, the best first (compare.ts).
// - narrower: the texts that already refer some of the cases of a referral with no level, each with its level.
export type Draft = {
  id: string;
  kind: ItemKind;
  reason: NotBuiltReason | null;
  isMissing: boolean;
  sources: ReviewSource[];
  parts: string[];
  near: string[];
  narrower: { level: number; source: ReviewSource }[];
  rule?: ComparedItem;
  endorsement?: BuiltEndorsement;
  typed?: TypedWording;
  wordingFor?: string;
  refused?: RefusedEndorsement;
  wrong?: WrongResult;
};

// opposites: the texts that disagree with a rule, when the check of opposite.ts ran.
// asking has the units that wait for a call with a new question. set must be the set that checked the units.
export type ReviewInput = {
  units: readonly MatchedUnit[];
  set: QuestionSet;
  endorsements: SpecEndorsements;
  sections: readonly SpecSection[];
  pictures: readonly PicturePage[];
  toPlain: (html: string) => string;
  asking?: ReadonlySet<string>;
  opposites?: readonly Opposite[];
};

// The kinds of result that Assist builds from the conditions.
const RULE_KINDS = ["warning", "refer", "decline", "endorsement-trigger"];
export const sameIdentifier = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const keyOf = (id: string, content: unknown) => `${id}\n${JSON.stringify(content)}`;

const outlineOf = oncePer(specOutline);
const plainTitle = (title: string) => title.replace(/^[\s#*_]+|[\s*_]+$/g, "");
// The titles of a section and of the sections above it, and the sentences above a unit. They can give the period of an amount.
// The words of the specification are found once, because it takes time. The other texts depend on the results.
const wordsAboveIn = oncePer((sections: readonly SpecSection[]) => {
  const outline = outlineOf(sections);
  const byId = new Map(sections.map((section, index) => [section.id, { ...section, above: outline.parents(index).map((parent) => sections[parent]!) }]));
  const inner = specUnits(sections).leftOut.filter(({ reason, sectionTitle, text }) => reason === "title" && !text.includes(sectionTitle));
  const leads = new Map<string, string>();
  // The words above a table can be of a section above. The ones of its own section are in earlierIn.
  const find = ({ source, start, sectionId }: SpecUnit) => {
    if (source === "item") return outline.lead(start) ?? "";
    const line = outline.before(start).split("\n").filter((one) => one.trim() !== "" && !one.includes("|")).at(-1) ?? "";
    return byId.get(sectionId)?.text.includes(line.trim()) ? "" : line;
  };
  // sectionIds has the section of the unit and the ones above it. A section beside it is not there.
  return (unit: SpecUnit) => {
    const lead = leads.get(unit.id) ?? find(unit);
    leads.set(unit.id, lead);
    const above = byId.get(unit.sectionId)?.above ?? [];
    const titles = inner.filter(({ sectionId, start }) => sectionId === unit.sectionId && start < unit.start).map(({ text }) => plainTitle(text));
    return { titles: [unit.sectionTitle, ...above.map(({ title }) => title).filter(isTimeTitle), ...titles], lead, sectionIds: new Set([unit.sectionId, ...above.map(({ id }) => id)]) };
  };
});

// The sentences of a unit that are about more than one rule. A row with a rule has none. A rule that no question can test is a rule too, and
// also one with a fault. A quote can have a sentence with no limit of its rule, such as "All figures are for last year. Refer wages over £500."
// Code cannot know that it is only for that rule, so it counts.
function sharedSentences({ unit, wrong }: MatchedUnit, sources: readonly ItemSource[]): string[] {
  const isRule = (kind: string) => RULE_KINDS.includes(kind) && kind !== "warning";
  const find = wrong.length > 0 ? ruleQuoteFinder(unit.text) : () => null;
  const rules = [
    ...sources.flatMap(({ quote, result }) => (isRule(result.kind) ? [{ quote, limits: result.rules.flat().map(({ testValue }) => testValue) }] : [])),
    ...wrong.flatMap(({ given }) => {
      const quote = isRule(given.kind) ? find(given.quote) : null;
      return quote === null ? [] : [{ quote, limits: given.anyOf.flat().flatMap(({ answers }) => answers) }];
    }),
  ];
  if (unit.source === "row" && rules.length > 0) return [];
  const sentences = [...unit.text.matchAll(/[^\n]+?(?:[.!?](?=\s)|(?=\n)|$)/g)].map(({ 0: text, index }) => ({ text, start: index, end: index + text.length }));
  return sentences.flatMap((sentence) => {
    const isOfRule = rules.some(({ quote, limits }) => {
      const own = sentences.filter(({ text, start, end }) => start < quote.end && quote.start < end && text.trim() !== "");
      const values = limits.flatMap((limit) => (limit === "" ? [] : [Number(limit)]));
      return own.includes(sentence) && (own.length === 1 || numbersIn(sentence.text).some((found) => found.values.some((value) => values.includes(value))));
    });
    return isOfRule ? [] : [sentence.text];
  });
}
const leadsIn = (sections: readonly SpecSection[], units: ReviewInput["units"]) => new Map(units.flatMap(({ unit }) => (unit.source === "item" ? [[unit.id, outlineOf(sections).lead(unit.start)] as const] : [])));

export function draftsOf({ units, set, endorsements, sections, pictures, toPlain, asking }: ReviewInput, choices: ReviewChoices): { drafts: Draft[]; pairs: ItemPair[]; timed: TimedSentence[] } {
  const byId = new Map(units.map((one, index) => [one.unit.id, { ...one, index }]));
  const pages = new Map(sections.map((section) => [section.id, pagesOfSection(section, pictures)]));
  const leads = leadsIn(sections, units);
  const sourceOf = (unit: SpecUnit, id: string, content: unknown, more: Partial<ReviewSource> = {}): ReviewSource => ({
    id,
    key: keyOf(id, content),
    unitId: unit.id,
    unit,
    decides: true,
    isCovered: false,
    isUnnamed: false,
    lead: leads.get(unit.id) ?? null,
    lacksAction: false,
    isOneCover: false,
    asksDate: false,
    amounts: [],
    chosenAmounts: {},
    proposed: null,
    doubtful: [],
    quote: null,
    reference: null,
    untested: null,
    untestedKinds: [],
    reason: null,
    authorityLevel: null,
    openLines: byId.get(unit.id)?.openLines ?? [],
    pages: pages.get(unit.sectionId) ?? [],
    ...more,
  });
  const found = sourcesOf(units);
  // The compare gives a source the action that the person chose. The key keeps the result of the model.
  const given = new Map(found.map(({ id, result }) => [id, { key: keyOf(id, result), lacksAction: result.kind === "refer" && result.untestedKinds.includes("doubt"), isOneCover: result.isOneCover === true, asksDate: result.rules.flat().some(({ measuredAt }) => measuredAt === "not-said") }]));
  const keyOfResult = ({ id }: ItemSource) => given.get(id)!.key;
  const resultSource = (source: ItemSource, more: Partial<ReviewSource> = {}) =>
    sourceOf(byId.get(source.unitId)!.unit, source.id, source.result, { key: keyOfResult(source), quote: source.quote, reference: source.reference, untested: source.result.untested, untestedKinds: source.result.untestedKinds, reason: source.result.reason, authorityLevel: source.result.authorityLevel, ...amountsBy.get(source.id)!, isUnnamed: isUnnamed(source.result) || source.isNamedByPerson === true, lacksAction: given.get(source.id)!.lacksAction, isOneCover: source.result.isOneCover === true, asksDate: given.get(source.id)!.asksDate, proposed: source.proposed ?? null, doubtful: source.doubtful ?? [], ...more });
  const draft = (id: string, kind: ItemKind, reason: NotBuiltReason | null, sources: ReviewSource[], more: Partial<Draft> = {}): Draft => ({ id, kind, reason, isMissing: false, sources, parts: [], near: [], narrower: [], ...more });

  // The results, with the choices of the person that change what is the same.
  const choiceOf = (source: ItemSource) => choices.items.get(keyOfResult(source))?.choice;
  const insurers = new Map(found.flatMap((source) => {
    const insurerId = choiceOf(source)?.insurerId;
    return insurerId === undefined ? [] : [[source.id, insurerId] as const];
  }));
  const actions = new Map(found.flatMap((source) => {
    const action = choiceOf(source)?.action;
    return action === undefined || !(given.get(source.id)!.lacksAction || given.get(source.id)!.isOneCover) ? [] : [[source.id, action] as const];
  }));
  const measuredAt = new Map(found.flatMap((source) => {
    const at = choiceOf(source)?.measuredAt;
    return at === undefined ? [] : [[source.id, at] as const];
  }));
  const openAmounts = amountReader(set, ruleTexts(set, toPlain));
  const wordsAbove = wordsAboveIn(sections);
  const textOf = new Map(sections.map(({ id, text }) => [id, text]));
  const inUnit = new Map<string, ItemSource[]>();
  for (const source of found) inUnit.set(source.unitId, [...(inUnit.get(source.unitId) ?? []), source]);
  const shared = units.map((one) => ({ unit: one.unit, text: sharedSentences(one, inUnit.get(one.unit.id) ?? []) }));
  // A title with nothing under it is also a unit. Its words are with the titles.
  const withTime = shared.flatMap(({ unit, text }) => {
    const own = plainTitle(unit.text) === unit.sectionTitle ? [] : text.filter(hasTime);
    return own.length === 0 ? [] : [{ unit, text: own }];
  });
  const nearTexts = (unit: SpecUnit) => {
    const { titles, lead, sectionIds } = wordsAbove(unit);
    const earlier = withTime.filter((one) => sectionIds.has(one.unit.sectionId) && one.unit.start < unit.start).flatMap(({ text }) => text);
    return { titles, sentence: [...earlier, lead].join("\n") };
  };
  const amountsBy = new Map(found.map((source): [string, Pick<ReviewSource, "amounts" | "chosenAmounts">] => {
    const { unitId, quote, result } = source;
    const { unit } = byId.get(unitId)!;
    if (!RULE_KINDS.includes(result.kind) || result.kind === "warning") return [source.id, { amounts: [], chosenAmounts: {} }];
    const beside = inUnit.get(unitId)!.filter((other) => other !== source && other.quote.start < quote.end && quote.start < other.quote.end).flatMap((other) => other.result.rules);
    const saved = choiceOf(source)?.amounts;
    const rest = `${unit.text.slice(0, quote.start)}\n${unit.text.slice(quote.end)}`;
    const open = openAmounts({ unit, quote: unit.text.slice(quote.start, quote.end), rest, ...nearTexts(unit), sectionText: textOf.get(unit.sectionId) ?? "", rules: result.rules, beside, ...(saved === undefined ? {} : { saved }) });
    return [source.id, { amounts: open, chosenAmounts: validAmounts(open, saved) }];
  }));
  const amounts = new Map([...amountsBy].map(([id, { chosenAmounts }]) => [id, chosenAmounts]));
  const endorsementsChosen = new Map(found.flatMap((source) => {
    const endorsement = choiceOf(source)?.endorsement;
    return endorsement === undefined ? [] : [[source.id, endorsement] as const];
  }));
  // A rule that the person left out, or that lost a pair, covers no other rule.
  const lost = new Set([...choices.pairs.values()].flatMap((entry) => entry.lost));
  const idsWith = (test: (source: ItemSource) => boolean | undefined) => new Set(found.filter(test).map(({ id }) => id));
  // The same for a rule with a number that the person did not accept.
  const isProposed = (source: ItemSource) => (source.proposed !== undefined || source.doubtful !== undefined) && !choiceOf(source)?.isAccepted;
  const notWide = idsWith((source) => isProposed(source) || choiceOf(source)?.isLeftOut || choiceOf(source)?.isAlone || lost.has(keyOfResult(source)));
  // A rule with a choice of its own stays an item, and also a new result in the place of one with a choice.
  const present = new Set(found.map(keyOfResult));
  const isNew = (source: ItemSource) => [...choices.items].some(([key, { unitId, beside }]) => unitId === source.unitId && !present.has(key) && !beside.includes(keyOfResult(source)));
  const notCovered = idsWith((source) => isProposed(source) || Object.keys(choiceOf(source) ?? {}).some((name) => !["insurerId", "measuredAt", "amounts", "endorsement"].includes(name)) || lost.has(keyOfResult(source)) || isNew(source));
  // The same rule from another text is still the same with a level of the person.
  const levels = new Map(found.flatMap((source) => {
    const level = choiceOf(source)?.level;
    return level === undefined ? [] : [[source.id, level] as const];
  }));
  const onlyLevel = idsWith((source) => levels.has(source.id) && !isProposed(source) && !lost.has(keyOfResult(source)) && !isNew(source) && Object.keys(choiceOf(source)!).every((name) => ["level", "isGroupLevel", "insurerId", "measuredAt", "amounts", "endorsement"].includes(name)));
  const compared = compareUnits(units, { levels, onlyLevel, set, insurers, actions, endorsements: endorsementsChosen, measuredAt, amounts, notWide, notCovered });
  // The parts of a divided item: each source that is alone, and the other ones together.
  const divided = new Map(compared.items.map((item): [string, ComparedItem[]] => {
    const alone = item.sources.length < 2 ? [] : item.sources.filter((source) => choiceOf(source)?.isAlone);
    if (alone.length === 0) return [item.id, [item]];
    const rest = item.sources.filter((source) => !alone.includes(source));
    const lists = item.sources.flatMap((source) => (alone.includes(source) ? [[source]] : source === rest[0] ? [rest] : []));
    return [item.id, lists.map((list) => itemOf(list, item.insurerId))];
  }));
  const isRule = ({ result }: ComparedItem) => RULE_KINDS.includes(result.kind);
  const byItem = new Map(compared.items.map((item) => [item.id, item]));
  const results = compared.items.flatMap((whole) =>
    divided.get(whole.id)!.map((item) => ({ item, near: compared.near.get(whole.id) ?? [], narrower: (compared.narrower.get(whole.id) ?? []).flatMap((id) => byItem.get(id)!.sources.flatMap((source) => (source.result.authorityLevel === null ? [] : [{ level: source.result.authorityLevel, source: resultSource(source) }]))), parts: divided.get(whole.id)!.length === 1 ? [] : whole.sources.map(keyOfResult) })),
  );
  // An endorsement has no pair here, because it gives no rule.
  const pairs = compared.pairs.filter(({ itemIds }) => itemIds.every((id) => isRule(byItem.get(id)!)));
  const split = pairs.flatMap(({ itemIds: [a, b], ...pair }) => divided.get(a)!.flatMap((one) => divided.get(b)!.map((other): ItemPair => ({ ...pair, itemIds: [one.id, other.id] }))));

  const drafts = results.flatMap(({ item, near, narrower, parts }) => {
    if (item.result.kind === "endorsement") return [];
    const isWarning = item.result.kind === "warning";
    return [draft(item.id, isWarning ? "warning" : "rule", null, [...item.sources.map((one) => resultSource(one)), ...item.covers.map((one) => resultSource(one, { decides: false, isCovered: true }))], { rule: item, parts, near, narrower })];
  });

  // The endorsement records. A result of the model for the same endorsement is one more source of the record.
  const records = [
    ...endorsements.built.filter(({ unit }) => byId.has(unit.id)).map((endorsement) => ({ endorsement, refused: undefined, row: endorsement })),
    ...endorsements.refused.filter(({ unit }) => byId.has(unit.id)).map((refused) => ({ endorsement: undefined, refused, row: refused })),
  ].map(({ row, ...one }) => {
    // One paragraph can have more than one wording.
    const id = `${row.unit.id}:record${row.quote === undefined ? "" : `:${row.quote.start}`}`;
    const source = sourceOf(row.unit, id, [row.identifier, row.title, row.text], { quote: row.quote ?? null });
    return { row, draft: draft(id, one.refused === undefined ? "endorsement" : "refused", one.refused === undefined ? null : "refused", [source], one) };
  });
  // The wordings of the person, each at the first text that has the name of its endorsement. A record of the specification has its own text.
  const isRecord = (name: string) => records.some(({ row, draft: { kind } }) => kind === "endorsement" && sameIdentifier(row.identifier, name));
  const typed = new Map([...choices.wordings].filter(([name]) => !isRecord(name)));
  const isPlaced = new Set<string>();
  const nextId = 1 + Math.max(0, ...endorsements.built.map(({ record }) => Number(record.unit.sourceId)));
  const typedDraft = (name: string, id: string, source: ReviewSource): Draft => {
    const key = wordingKey(name);
    const own = typed.get(key)!;
    isPlaced.add(key);
    return draft(id, "endorsement", null, [source], { endorsement: typedEndorsement(source.unit, own, nextId + [...typed.keys()].indexOf(key)), typed: own, wordingFor: name });
  };
  for (const { item } of results.filter((one) => one.item.result.kind === "endorsement")) {
    const [source] = item.sources;
    const same = records.filter(({ row }) => sameIdentifier(row.identifier, item.result.endorsement ?? ""));
    // A refused row can have no identifier.
    const record = same.find(({ row }) => row.unit.id === source!.unitId) ?? same[0] ?? records.find(({ row }) => row.unit.id === source!.unitId && row.identifier === "");
    const name = item.result.endorsement ?? "";
    // What the model could not test, such as "the text is missing", has its answer in the wording.
    if (typed.has(wordingKey(name)) && !isPlaced.has(wordingKey(name))) drafts.push(typedDraft(name, item.id, resultSource(source!, { untested: null, untestedKinds: [] })));
    else if (record === undefined) drafts.push(draft(item.id, "no-record", "no-record", [resultSource(source!)], { rule: item, wordingFor: name }));
    else record.draft.sources.push(resultSource(source!, { decides: source!.result.untested !== null }));
  }
  // No text gives this endorsement, so it goes to the first rule that adds it. When the person took back the choice of a rule that names none,
  // the wording stays at such a rule, so that the words of the person are not lost.
  const triggers = drafts.filter(({ rule }) => rule?.result.kind === "endorsement-trigger");
  for (const key of typed.keys()) {
    const nameIn = ({ rule }: Draft) => rule!.result.endorsement ?? choiceOf(rule!.sources[0]!)?.endorsement;
    const home = isPlaced.has(key) ? undefined : (triggers.find((one) => wordingKey(nameIn(one) ?? "") === key) ?? triggers.find((one) => one.rule!.result.endorsement === null));
    if (home === undefined) continue;
    const [{ unit, unitId, quote }] = home.sources as [ReviewSource];
    const id = `${unitId}:wording:${key}`;
    drafts.push(typedDraft(nameIn(home) !== undefined && wordingKey(nameIn(home)!) === key ? nameIn(home)! : typed.get(key)!.identifier, id, sourceOf(unit, id, "wording", { quote })));
  }
  drafts.push(...records.map((record) => record.draft));

  const unread = new Set(endorsements.unread.map(({ id }) => id));
  const used = new Set(drafts.flatMap(({ sources }) => sources.map(({ unitId }) => unitId)));
  for (const { unit, state: matchState, wrong, problem, unread: notRead, failure } of units) {
    const state = asking?.has(unit.id) ? "waiting" : matchState;
    // Before the end of the calls, the next call can still correct a fault.
    const seen = new Map<string, number>();
    const faults = (state === "waiting" ? [] : wrong).map((one) => {
      const base = `${unit.id}:fault:${one.given.kind}:${one.given.quote}`;
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      const id = count === 1 ? base : `${base}:${count}`;
      return draft(id, "fault", "fault", [sourceOf(unit, id, one.given, { quote: ruleQuoteFinder(unit.text)(one.given.quote), untested: one.given.untested })], { wrong: one });
    });
    drafts.push(...faults);
    const isMissing = state === "not-built" && (faults.length === 0 || notRead > 0);
    const reason = state === "waiting" || state === "failed" ? state : state === "done" && !used.has(unit.id) && unread.has(unit.id) ? "unread" : null;
    const id = `${unit.id}:unit`;
    if (isMissing || reason !== null) drafts.push(draft(id, "unit", reason, [sourceOf(unit, id, [isMissing ? "missing" : reason, problem, failure?.kind ?? null, notRead])], { isMissing }));
  }

  const placeOf = ({ sources: [first] }: Draft) => [byId.get(first!.unitId)!.index, first!.quote?.start ?? -1] as const;
  drafts.sort((a, b) => placeOf(a)[0] - placeOf(b)[0] || Number(a.kind === "unit") - Number(b.kind === "unit") || placeOf(a)[1] - placeOf(b)[1]);
  return { drafts, pairs: split, timed: timedSentences(shared) };
}
