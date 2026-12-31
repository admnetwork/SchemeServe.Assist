import { markAdded } from "./added-loadings";
import type { QuestionSet } from "../../question-set/types";
import { shownWhen } from "../rules/shown-when";
import type { SpecUnit } from "../rules/units";
import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { pagesOf, type SetField, type SetPage } from "../spec-suggest";
import { clashOf } from "./item-clash";
import type { Cell, NotBuilt, RatingItem, RatingSpec } from "./items";
import { ratedQuestions } from "./questions";
import { factOf } from "./choice";
import { addPoints } from "./rate-points";
import { itemIds } from "./item-id";
import { hasNumber, hasOneNumber, otherText } from "./normal-rate";
import { openWords } from "./price-text";
import { fixedCoversOf, NEEDS_SUM, pricedCover, readItem, slicedSum, unitsOf, type ItemContext, type ReadItem } from "./read-item";
import { isUplift } from "./quote-types";
import type { GivenCover, GivenItem, NoRate, RatingsInput, RatingsReply } from "./reply";
import { quoteOf } from "./sentences";
import { chargeTexts } from "./no-base-price";
import { notSentTitles, unusedTables, refusalOf } from "./unused-tables";
import { rateUnits } from "./units";
import { amountOf } from "./unpriced";
import { changedCovers, shownBy } from "./absent-charges";
import { withParts, type MadeParts } from "./cover-parts";
import { coverInPlace, requiredInPlace, swapAsks } from "./same-question";

// The read of the rate tables of a specification (slice 12 Part B Task 19). Each call takes a group of units. Code checks each
// item, and it sends the items with a fault and the units with no item one more time. The module makes no network call.
//
// The state holds what the model gave, and not the checked items. So the items stay when the question set changes, and code
// checks them against the new set.

// - call-failed: message is the fixed text of the act route.
// - too-large: a new call fails again.
export type ReadFailure = { kind: "call-failed"; message: string } | { kind: "too-large" } | { kind: "unreadable" };
export type ReadOutcome = { reply: RatingsReply } | { failure: ReadFailure };

// pass is the next call of the group: the first one, the one with the faults, or none. unread counts the items of the last reply
// that code could not read.
export type RateGroup = { id: string; unitIds: string[]; pass: "first" | "again" | "ended"; failure: ReadFailure | null; hasReply: boolean; covers: GivenCover[]; items: GivenItem[]; noRate: NoRate[]; unread: number };
type RateUnit = { unit: SpecUnit; above: string[]; before: string };
// made is there only for the rating, and never in the state (cover-parts.ts).
// notSent has the units of the sections with no word of a price or no amount.
export type RatingRead = { groups: RateGroup[]; units: ReadonlyMap<string, RateUnit>; notSent: SpecUnit[]; made?: MadeParts };

export function startRead(sections: readonly SpecSection[]): RatingRead {
  const { groups, notSent } = rateUnits(sections);
  const outline = specOutline(sections);
  const above = new Map(sections.map(({ id }, index) => [id, outline.above(index)]));
  return {
    groups: groups.map((units, index) => ({ id: `group-${index + 1}`, unitIds: units.map(({ id }) => id), pass: "first", failure: null, hasReply: false, covers: [], items: [], noRate: [], unread: 0 })),
    units: new Map(groups.flat().map((unit) => [unit.id, { unit, above: above.get(unit.sectionId) ?? [], before: outline.before(unit.start).trimEnd() }])),
    notSent,
  };
}

const nameKey = (name: string) => name.trim().toLowerCase();

// The covers of all groups. The first one with a sum insured gives the cover, and another sum insured for the same name stays in
// the list, so that readItem can find it.
function allCovers({ groups }: Pick<RatingRead, "groups">, covers = groups.flatMap((group) => group.covers)): GivenCover[] {
  const found: GivenCover[] = [];
  for (const cover of covers) {
    const at = found.findIndex(({ name }) => nameKey(name) === nameKey(cover.name));
    if (at === -1) found.push(cover);
    else if (found[at]!.sumInsured === null) found[at] = { ...cover, name: found[at]!.name };
    else if (cover.sumInsured !== null && cover.sumInsured !== found[at]!.sumInsured) found.push({ ...cover, name: found[at]!.name });
  }
  return found;
}

// True when the question gives no amount, such as a list of limits. A rate cannot multiply it.
const isNoAmount = (question: string | null, questions: ReturnType<typeof ratedQuestions>) => question !== null && questions.has(question) && questions.get(question)?.controlType !== "Money";

// The covers with the sum that the slices of their rate name, when the model gives no sum insured, or a question with no amount (slices.ts).
function ratedCovers(read: RatingRead, set: QuestionSet): GivenCover[] {
  const questions = ratedQuestions(set);
  const inPlace = requiredInPlace(set);
  const units = new Map([...read.units].map(([id, { unit }]) => [id, unit]));
  const items = read.groups.flatMap((group) => group.items);
  const given = read.groups.flatMap(({ covers }) => covers);
  // Another call can name the amount.
  const hasAmount = (name: string) => given.some((cover) => nameKey(cover.name) === nameKey(name) && cover.sumInsured !== null && !isNoAmount(cover.sumInsured, questions));
  const all = given.map((cover) => (isNoAmount(cover.sumInsured, questions) && hasAmount(cover.name) ? { ...cover, sumInsured: null } : cover));
  return allCovers(read, all).map((one) => {
    const cover = coverInPlace(one, inPlace);
    if (cover.sumInsured !== null && !isNoAmount(cover.sumInsured, questions)) return cover;
    const sums = [...new Set(items.flatMap((item) => (item.cover !== null && nameKey(item.cover) === nameKey(cover.name) ? (slicedSum(item, units, questions) ?? []) : [])))];
    return sums.length === 1 ? { ...cover, sumInsured: sums[0]! } : cover;
  });
}

type GroupCheck = { group: RateGroup; items: ReadItem[]; missing: string[] };

// Each item of each group, with the id that item-id.ts gives. missing has the units with no item and no reason.
function checkGroups(read: RatingRead, set: QuestionSet): GroupCheck[] {
  const covers = ratedCovers(read, set);
  const inPlace = requiredInPlace(set);
  const fixedCovers = fixedCoversOf(read.groups.flatMap(({ items }) => items));
  const rules = new Set(read.groups.flatMap(({ noRate }) => noRate.flatMap(({ unitId, reason }) => (reason === "rule" ? [unitId] : []))));
  // The covers that already have the text. A text of another cover gives no price for this one.
  const coversOf = (id: string) => read.groups.flatMap(({ items }) => items).flatMap((item) => (unitsOf(item).includes(id) ? [item.cover] : []));
  const texts = [...[...read.units.values()].map(({ unit }) => unit), ...read.notSent].filter(({ id }) => !rules.has(id)).map(({ id, text }) => ({ id, text, covers: coversOf(id) }));
  return read.groups.map((group) => {
    const context: ItemContext = { set, covers, fixedCovers, texts, inPlace, ...(read.made === undefined ? {} : { partOf: read.made.partOf }), units: new Map(group.unitIds.map((id) => {
      const { unit, above, before } = read.units.get(id)!;
      return [id, { ...unit, above, before }];
    })) };
    const ids = itemIds(group.items, group.id);
    const items = group.items.map((given, index): ReadItem => {
      const own = readItem(given, context, ids[index]!);
      const ask = read.made?.asks.get(given);
      if (own.state !== "built") return own;
      const asks = [...(ask === undefined ? [] : [ask]), ...swapAsks(given.factors.map(({ question }) => question), own.item.factors.map(({ question }) => question), inPlace, set)];
      return asks.length === 0 ? own : { ...own, item: { ...own.item, asks } };
    });
    const held = new Set([...group.items.flatMap(unitsOf), ...group.noRate.map(({ unitId }) => unitId)]);
    return { group, items, missing: group.unitIds.filter((id) => !held.has(id)) };
  });
}

const wrongOf = ({ items }: GroupCheck) => items.flatMap((one) => (one.state === "wrong" ? [one] : []));
const isOpen = (check: GroupCheck) => !check.group.hasReply || check.missing.length > 0 || check.group.unread > 0 || wrongOf(check).length > 0;
const checkOf = (read: RatingRead, groupId: string, set: QuestionSet) => checkGroups(read, set).find(({ group }) => group.id === groupId);

// The pages with the answers of each question that has no options of its own, such as a YesNo question of a built set. Without them the
// model cannot know what the question stores.
function withAnswers(pages: readonly SetPage[], set: QuestionSet): SetPage[] {
  const questions = ratedQuestions(set);
  const full = <Field extends SetField>(field: Field): Field => {
    const answers = field.options === undefined ? (questions.get(field.name)?.answers ?? []) : [];
    return answers.length === 0 ? field : { ...field, options: answers };
  };
  return pages.map((page) => ({ ...page, questions: page.questions.map((question) => ({ ...full(question), ...(question.columns === undefined ? {} : { columns: question.columns.map(full) }) })) }));
}

// The input of the next call of a group, or null when it needs no call. The second call has only the units of the wrong items and
// the units with no item. When code cannot name the units of an item that it could not read, the call has each unit again.
export function readInput(read: RatingRead, groupId: string, set: QuestionSet): RatingsInput | null {
  const check = checkOf(read, groupId, set);
  if (check === undefined || check.group.pass === "ended" || !isOpen(check)) return null;
  const { group, items, missing } = check;
  const wrong = wrongOf(check);
  const open = new Set([...missing, ...wrong.flatMap(({ given }) => unitsOf(given))]);
  const known = group.unitIds.filter((id) => open.has(id));
  const units = (known.length > 0 ? known : group.unitIds).map((id) => {
    const { unit, above, before } = read.units.get(id)!;
    return { id, sectionTitle: unit.sectionTitle, above, before, header: unit.header, text: unit.text };
  });
  const earlier = { covers: allCovers(read), done: items.filter(({ state }) => state !== "wrong").map(({ given }) => given.label), wrong: wrong.map(({ given, faults }) => ({ item: given, faults })) };
  return { units, pages: withAnswers(pagesOf(set), set), shownWhen: shownWhen(set), ...(group.hasReply ? { earlier } : {}) };
}

// The groups that "Go on" calls. A group that was too large needs "Run again".
export const openReadGroups = (read: RatingRead, set: QuestionSet): string[] =>
  checkGroups(read, set).filter((check) => check.group.pass !== "ended" && check.group.failure?.kind !== "too-large" && isOpen(check)).map(({ group }) => group.id);

const withGroup = (read: RatingRead, id: string, change: Partial<RateGroup>): RatingRead => ({ ...read, groups: read.groups.map((group) => (group.id === id ? { ...group, ...change } : group)) });

const subjectOf = ({ basis, appliesTo, target, cover }: GivenItem) => JSON.stringify([basis, appliesTo, target, cover === null ? null : nameKey(cover)]);

// Records the end of a call that had the input of readInput. A failure keeps each good item.
export function recordRead(read: RatingRead, groupId: string, outcome: ReadOutcome, set: QuestionSet): RatingRead {
  const check = checkOf(read, groupId, set);
  if (check === undefined) return read;
  if ("failure" in outcome) return withGroup(read, groupId, { failure: outcome.failure });
  const { group, items } = check;
  const { reply } = outcome;
  const added = reply.items.flatMap((item) => item ?? []);
  const good = items.filter(({ state }) => state !== "wrong").map(({ given }) => given);
  // A good item that comes back is not a new one.
  const isRepeat = (item: GivenItem) => good.some((one) => subjectOf(one) === subjectOf(item) && unitsOf(item).every((id) => unitsOf(one).includes(id)));
  const fresh = added.filter((item) => !isRepeat(item));
  const answered = new Set([...added.flatMap(unitsOf), ...reply.noRate.map(({ unitId }) => unitId)]);
  // A wrong item with a unit that nothing answers stays, so that a person can see it.
  const still = wrongOf(check).map(({ given }) => given).filter((item) => !unitsOf(item).every((id) => answered.has(id)));
  // The second reply has only the open units, so it can name no sum insured for a cover of a good item. The good item keeps its own.
  const rated = new Set(good.flatMap(({ basis, cover }) => (NEEDS_SUM.includes(basis) && cover !== null ? [nameKey(cover)] : [])));
  const sumOf = (name: string) => (rated.has(nameKey(name)) ? (group.covers.find((one) => nameKey(one.name) === nameKey(name))?.sumInsured ?? null) : null);
  // The second reply can name the limit of the cover, when the first one had the amount of the rate.
  const questions = ratedQuestions(set);
  const amountBefore = (name: string) => group.covers.find((one) => nameKey(one.name) === nameKey(name) && one.sumInsured !== null && questions.has(one.sumInsured) && !isNoAmount(one.sumInsured, questions))?.sumInsured;
  const names = new Set(reply.covers.map(({ name }) => nameKey(name)));
  const noRate = new Map([...group.noRate, ...reply.noRate].filter(({ unitId }) => group.unitIds.includes(unitId)).map((one) => [one.unitId, one]));
  const recorded = withGroup(read, groupId, {
    hasReply: true,
    covers: [...group.covers.filter(({ name }) => !names.has(nameKey(name))), ...reply.covers.map((cover) => ({ ...cover, sumInsured: isNoAmount(cover.sumInsured, questions) ? (amountBefore(cover.name) ?? cover.sumInsured) : (cover.sumInsured ?? sumOf(cover.name)) }))],
    items: [...good, ...fresh, ...still],
    noRate: [...noRate.values()],
    unread: reply.items.length - added.length,
  });
  const pass = group.pass === "first" && isOpen(checkOf(recorded, groupId, set)!) ? "again" : "ended";
  return withGroup(recorded, groupId, { pass, failure: null });
}

// "Run again" of one group: a new call for its open units, and one correction. A group with nothing open stays the same.
export function runReadAgain(read: RatingRead, groupId: string, set: QuestionSet): RatingRead {
  const check = checkOf(read, groupId, set);
  return check === undefined || !isOpen(check) ? read : withGroup(read, groupId, { pass: check.group.pass === "ended" ? "first" : check.group.pass, failure: null });
}

// The groups with an item or a cover that names one of these questions. The person took them out of the build (spec-asked-twice.ts).
export const groupsWith = ({ groups }: RatingRead, gone: { has: (name: string) => boolean }): string[] =>
  groups.filter(({ items, covers }) => [...items.flatMap(({ factors }) => factors.map(({ question }) => question)), ...covers.flatMap(({ sumInsured, chosenBy }) => [sumInsured, chosenBy?.question ?? null])].some((name) => name !== null && gone.has(name))).map(({ id }) => id);

// The read with these groups as before their first call. A cover is no item, so a call for the open units alone cannot correct it.
export const readFromStart = (read: RatingRead, ids: readonly string[]): RatingRead =>
  ids.reduce((all, id) => withGroup(all, id, { pass: "first", failure: null, hasReply: false, covers: [], items: [], noRate: [], unread: 0 }), read);

// The state of a unit:
// - item: each of its items is built or aside. no-rate: the model gave a reason of the closed list.
// - not-built: the calls ended, and the unit has a wrong item or no item. problem says why.
// - failed: the call of the group failed. waiting: a call is still necessary. not-sent: its section can hold no rate.
// openAmounts has the amounts of the text that no item uses, also of a unit with no rate. A rate can be there that the model did not give.
export type RateUnitState = { unit: SpecUnit; groupId: string | null; state: "item" | "no-rate" | "not-built" | "failed" | "waiting" | "not-sent"; items: ReadItem[]; reason: NoRate["reason"] | null; problem: string | null; failure: ReadFailure | null; openAmounts: string[] };

export const READ_PROBLEM = { missing: "The model gave no item and no reason for this text.", wrong: "Assist does not use an item with a fault. Compare it with the text." } as const;

const AMOUNTS = /(?:[£€$]|\b(?:GBP|EUR|USD))\s?([0-9][0-9,]*(?:\.[0-9]+)?)|([0-9]+(?:\.[0-9]+)?)\s?%/g;

function openAmounts({ id, text }: SpecUnit, items: readonly ReadItem[]): string[] {
  const used = items.flatMap(({ given }) => given.cells.filter(({ unitId }) => unitId === id)).flatMap(({ value, when }) => [value, ...when.flatMap(({ from, to }) => [from, to])]).flatMap((number) => (number === null ? [] : [Number(number)]));
  // The end of a range can be one step from the number of the text (check-items.ts).
  const isUsed = (amount: number) => used.some((number) => [0, 0.01, 1].some((step) => Math.abs(Math.abs(number - amount) - step) < 0.0001));
  return [...text.matchAll(AMOUNTS)].filter(([, money, percent]) => !isUsed(Number((money ?? percent)!.replaceAll(",", "")))).map(([all]) => all);
}

// Each unit of the specification one time.
export function readUnits(given: RatingRead, set: QuestionSet): RateUnitState[] {
  const read = withParts(given, set);
  const sent = checkGroups(read, set).flatMap(({ group, items, missing }) =>
    group.unitIds.map((id): RateUnitState => {
      const { unit } = read.units.get(id)!;
      const own = items.filter(({ given }) => unitsOf(given).includes(id));
      const isWrong = own.some(({ state }) => state === "wrong");
      const isMissing = missing.includes(id);
      const base = { unit, groupId: group.id, items: own, reason: null, problem: null, failure: null, openAmounts: isMissing ? [] : openAmounts(unit, own) };
      if (!isWrong && !isMissing) return own.length > 0 ? { ...base, state: "item" } : { ...base, state: "no-rate", reason: group.noRate.find(({ unitId }) => unitId === id)!.reason };
      const problem = isWrong ? READ_PROBLEM.wrong : group.hasReply ? READ_PROBLEM.missing : null;
      if (group.failure !== null) return { ...base, state: "failed", problem, failure: group.failure };
      return { ...base, state: group.pass === "ended" ? "not-built" : "waiting", problem };
    }),
  );
  return [...sent, ...read.notSent.map((unit): RateUnitState => ({ unit, groupId: null, state: "not-sent", items: [], reason: null, problem: null, failure: null, openAmounts: [] }))];
}

// What the rating of one type of quote can have one time only.
const oneTimeKey = ({ basis, target, appliesTo }: RatingItem): string | null => (basis === "loading" ? null : `${appliesTo ?? "new-business"} ${basis === "per-1000" || basis === "percent" || basis === "fixed" ? `rate ${target.kind === "cover" ? target.cover : ""}` : basis}`);

export type RatingsRead = { spec: RatingSpec; aside: Extract<ReadItem, { state: "aside" }>[]; wrong: Extract<ReadItem, { state: "wrong" }>[] };

type BuiltRead = Extract<ReadItem, { state: "built" }>;

// The rating items for prepareSet and buildRating. Two items that give the same thing cannot both be in a rating, because the last one
// would win with no word. So the first one stays, and the other one goes aside with the reason.
export function ratingSpecOf(state: RatingRead, set: QuestionSet): RatingsRead {
  const read = withParts(state, set);
  const all = checkGroups(read, set).flatMap(({ items }) => items);
  const found: RatingsRead = { spec: { covers: [], items: [] }, aside: [], wrong: [] };
  const taken = new Map<string, RatingItem>();
  // A second item with the same numbers changes nothing. A specification often gives its fees and its minimum two times.
  const repeats = new Set<GivenItem>();
  const givenOf = new Map<RatingItem, GivenItem>();
  const numbers = (cells: readonly Cell[]) => cells.flatMap((cell) => (cell.state === "built" ? [`${Number(cell.value)} ${cell.discount === true}`] : []));
  // Another part of the specification can name the commission and give no number, or refer it. The item with the number then speaks for both,
  // and it takes the text of the other one. A loading is about its own fact, so only the uplifts are about one thing.
  const isOneThing = ({ item }: BuiltRead) => item.basis !== "loading" || isUplift(item);
  const isSame = (one: BuiltRead, other: ReadItem) => other !== one && other.state !== "wrong" && subjectOf(other.given) === subjectOf(one.given) && hasNumber(other.given) && (other.state === "built" ? isOneThing(other) : hasOneNumber(one.given));
  const isEmpty = (one: BuiltRead) => isOneThing(one) && one.item.cells.every(({ state }) => state === "decision" || state === "refer") && all.some((other) => isSame(one, other));
  const empty: BuiltRead[] = [];
  for (const one of all) {
    if (one.state === "built" && isEmpty(one)) {
      empty.push(one);
    } else if (one.state === "wrong") found.wrong.push(one);
    else if (one.state === "aside") found.aside.push(one);
    else {
      const key = oneTimeKey(one.item);
      const first = key === null ? found.spec.items.find((item) => item.appliesTo === one.item.appliesTo && clashOf(item, one.item) === "same") : taken.get(key);
      if (first !== undefined) {
        found.aside.push({ state: "aside", given: one.given, reasons: [`${first.label} gives this already. Compare the two.`] });
        if (numbers(one.item.cells).every((number) => numbers(first.cells).includes(number))) repeats.add(one.given);
      }
      else {
        if (key !== null) taken.set(key, one.item);
        found.spec.items.push(one.item);
        givenOf.set(one.item, one.given);
      }
    }
  }
  for (const [item, given] of givenOf) {
    const source = read.made.copies.get(given);
    const rate = [...givenOf].find(([, other]) => other === source?.rate)?.[0];
    if (source !== undefined && rate !== undefined) item.copyOf = { item: rate.id, cover: source.cover };
  }
  // Each part that the ratings do not have: a cover with no price, an item that Assist cannot build yet, an item with a
  // fault, and a text with no item. A price without them can be wrong, so the editor and the hand over name each one.
  const textsOf = (given: GivenItem) => unitsOf(given).flatMap((id) => read.units.get(id)?.unit.text ?? []).join("\n");
  // A line of an item that is not in the rating quotes its own sentences, so that a person sees a condition that no check finds.
  const allGiven = all.map((one) => one.given);
  const quotesOf = (one: GivenItem) => unitsOf(one).flatMap((id) => { const text = read.units.get(id)?.unit.text; return text === undefined ? [] : [quoteOf(text, one, allGiven.filter((other) => unitsOf(other).includes(id)))]; }).join("\n");
  const OTHER_TYPE = { adjustment: "It is for an adjustment.", renewal: "It is for a renewal." } as const;
  // A cover with a percentage of other premiums has its price in the premiums of the other covers.
  const priced = new Set(found.spec.items.filter(({ appliesTo }) => appliesTo === undefined).flatMap(({ target, share }) => (target.kind === "cover" ? [target.cover] : share === undefined ? [] : [share.cover])));
  // A cover with parts has its price in them.
  read.made.partOf.forEach((cover, part) => void (priced.has(part) && priced.add(cover)));
  const bases = new Set(allCovers(read).flatMap(({ name, sumInsured, chosenBy }) => (priced.has(name) ? [sumInsured, chosenBy?.question] : [])).flatMap((question) => question ?? []));
  const changesOf = (given: GivenItem): Pick<NotBuilt, "changes" | "values" | "shownBy" | "isMinimum"> => { const changes = changedCovers(given, priced); const shown = changes.length === 0 ? undefined : shownBy(given, set, bases); return changes.length === 0 ? {} : { ...(shown === undefined ? {} : { shownBy: shown }), ...(given.basis === "minimum" ? { isMinimum: true as const } : {}), changes, values: given.cells.flatMap(({ value }) => value ?? []) }; };
  const named = (given: GivenItem, reasons: readonly string[]): NotBuilt[] => [
    { ...changesOf(given), label: given.label, source: quotesOf(given), ...(given.appliesTo === "new-business" ? { reason: reasons.join(" ") } : { reason: [OTHER_TYPE[given.appliesTo], ...reasons].join(" "), isOtherType: true as const }) },
  ];
  for (const one of empty) {
    const text = otherText(one.given, textsOf(one.given));
    const host = found.spec.items.find((item) => { const given = givenOf.get(item); return given !== undefined && isSame(one, { state: "built", given, item }); });
    found.aside.push({ state: "aside", given: one.given, reasons: ["Another item gives the number, and this text gives none."] });
    // With no such item in the rating, the text has a line of its own.
    if (host !== undefined || text === undefined) repeats.add(one.given);
    if (host !== undefined && text !== undefined) host.otherCases = { ...host.otherCases, texts: [...(host.otherCases?.texts ?? []), text] };
  }
  const states = readUnits(read, set);
  // The sentences that gave a default (choice.ts). They are not open any more.
  const defaults = found.spec.items.flatMap(({ choice }) => choice?.source ?? []);
  const titleOf = ({ unit }: RateUnitState) => (unit.sectionTitle.trim() === "" ? "A part with no title" : unit.sectionTitle);
  // Such as a default limit that the insurer must confirm.
  const openPoints = states.filter((one) => one.state === "no-rate" && one.reason === "open-point" && one.openAmounts.length > 0 && !defaults.some((text) => one.unit.text.includes(text)));
  const lost = states.filter(({ state, items }) => state === "not-built" && items.length === 0);
  // The model can give a row of a rate table as a rule, because it refers. The item then has no cell for the case of that row.
  const tableOf = ({ unit }: RateUnitState) => (unit.source === "row" && unit.header.length > 0 ? JSON.stringify([unit.sectionId, unit.header]) : undefined);
  const rowRules = states.filter((one) => one.state === "no-rate" && one.reason === "rule");
  // A fixed price with two rows of a table has the other rows too. Without the row that refers, its case would get the price of another row.
  const joined = new Set<RateUnitState>();
  found.spec.items = found.spec.items.map((item) => {
    const given = givenOf.get(item);
    if (item.basis !== "fixed" || item.factors.length > 0 || given === undefined) return item;
    const tables = states.filter(({ unit }) => given.cells.some(({ unitId }) => unitId === unit.id)).flatMap((one) => tableOf(one) ?? []);
    const lostRows = rowRules.filter((one) => tables.filter((table) => table === tableOf(one)).length > 1);
    if (lostRows.length === 0) return item;
    lostRows.forEach((one) => joined.add(one));
    const cells = [...item.cells, ...lostRows.map(({ unit }): Cell => ({ label: unit.cells[0]?.trim() || unit.text, when: [], source: unit.text, state: "refer" }))];
    return { ...item, cells, choice: item.choice ?? { fact: factOf(given, cells.map(({ label }) => label)), used: null } };
  });
  const rows = rowRules.filter((one) => !joined.has(one)).flatMap((one) => {
    const table = tableOf(one);
    // A table with one subject in each row, such as a list of limits and fees, has items with no factor.
    const inTable = table === undefined ? [] : states.filter((other) => other.state === "item" && tableOf(other) === table).flatMap(({ items }) => items);
    // A fee or a commission has one number, so the other rows are not its cases.
    const item = inTable.find(({ given }) => given.factors.length > 0 && !hasOneNumber(given) && given.appliesTo === "new-business");
    return item === undefined ? [] : [{ label: item.given.label, reason: "No cell of the item has this row of its table.", source: one.unit.text }];
  });
  // An item that gives the price of a cover and is not in the rating has its own line.
  const withItem = new Set([...found.aside, ...found.wrong].flatMap(({ given }) => (given.cover === null || given.basis === "minimum" || given.appliesTo !== "new-business" ? [] : [nameKey(given.cover)])));
  const notBuilt: NotBuilt[] = [
    ...allCovers(read).filter(({ name }) => !priced.has(name) && !withItem.has(nameKey(name))).map(({ name }) => ({ label: name, reason: "No rate item gives its price." })),
    ...found.aside.filter(({ given }) => !repeats.has(given)).flatMap(({ given, reasons }) => named(given, reasons)),
    ...found.wrong.flatMap(({ given, faults }) => named(given, faults)),
    ...lost.map((one) => ({ label: titleOf(one), reason: one.problem ?? READ_PROBLEM.missing, source: one.unit.text })),
    ...openPoints.map((one) => ({ label: titleOf(one), reason: `The specification leaves this open, and it gives ${new Intl.ListFormat("en-GB").format(one.openAmounts)}.`, source: one.unit.text })),
    ...rows,
  ];
  if (notBuilt.length > 0) found.spec.notBuilt = notBuilt;
  // One call can name the question of a cover, and another call not.
  const inPlace = requiredInPlace(set);
  const chosenBy = (name: string) => {
    // With no price, each of the two questions of a swap refers the case, so nothing needs an answer (same-question.ts).
    const all = read.groups.flatMap(({ covers }) => covers).flatMap((cover) => [cover, coverInPlace(cover, inPlace)]).flatMap((cover) => (nameKey(cover.name) === nameKey(name) ? (cover.chosenBy ?? []) : []));
    return [...new Map(all.map((one) => [JSON.stringify([one.question, one.answer]), one])).values()];
  };
  const noPrice = [...new Set(allCovers(read).map(({ name }) => name))].filter((name) => !priced.has(name)).map((name) => ({ name, chosenBy: chosenBy(name), ...(chosenBy(name).length > 0 ? {} : amountOf(name, allCovers(read), set)) }));
  if (noPrice.length > 0) found.spec.noPrice = noPrice;
  // A loading of a cover with no price has no charge to change. buildRating says so when it then changes no cover.
  found.spec.items = found.spec.items.map((item) => (item.covers === undefined ? item : { ...item, covers: item.covers.filter((name) => priced.has(name)) }));
  const fixedCovers = fixedCoversOf(read.groups.flatMap(({ items }) => items));
  const { found: words, noItem } = openWords({
    units: states.map(({ unit, state, reason }) => ({ ...unit, before: read.units.get(unit.id)?.before ?? "", isRule: state === "no-rate" && reason === "rule", refusal: refusalOf({ state, reason }) })),
    built: [...givenOf].flatMap(([own, given]) => found.spec.items.filter(({ id }) => id === own.id).map((item) => ({ item, given, unitIds: unitsOf(given) }))),
    aside: found.aside.filter(({ given }) => !repeats.has(given)).map(({ given }) => ({ given, unitIds: unitsOf(given) })),
    named: new Set([...repeats, ...found.wrong.map(({ given }) => given)].flatMap(unitsOf)),
    absent: [...found.aside, ...found.wrong].map(({ given }) => ({ given, unitIds: unitsOf(given) })),
    told: new Set(empty.flatMap(({ given }) => unitsOf(given))),
    covers: allCovers(read).map(({ name }) => name),
    defaults,
    set,
  });
  found.spec.items = found.spec.items.map((item) => {
    const own = words.get(item.id);
    return own === undefined ? item : { ...item, ...(own.openWords.length === 0 ? {} : { openWords: own.openWords }), ...(own.leftTexts.length === 0 ? {} : { leftTexts: own.leftTexts }), ...(own.around.length === 0 ? {} : { around: own.around }) };
  });
  const sectionOf = (id: string) => read.units.get(id)?.unit.sectionId ?? [];
  found.spec.items = markAdded(
    addPoints(found.spec.items, ratedCovers(read, set).flatMap((cover) => pricedCover(cover, { fixedCovers }) ?? []), set),
    ({ id }) => [...givenOf].flatMap(([own, given]) => (own.id === id ? unitsOf(given).flatMap(sectionOf) : [])),
    (section) => states.flatMap(({ unit }) => (unit.sectionId === section ? [unit.text] : [])),
  );
  const noItemTexts = [...unusedTables(states), ...noItem];
  if (noItemTexts.length > 0) found.spec.noItemTexts = noItemTexts;
  const charges = chargeTexts([...states.filter(({ state, reason }) => state !== "no-rate" || reason !== "test-case").map(({ unit }) => unit), ...read.notSent]);
  if (charges.length > 0) found.spec.chargeTexts = charges;
  const notSent = notSentTitles(read.notSent);
  if (notSent.length > 0) found.spec.notSent = notSent;
  found.spec.covers = ratedCovers(read, set).flatMap((cover) => (priced.has(cover.name) ? (pricedCover(cover, { fixedCovers }) ?? []) : [])).map((cover) => {
    const partOf = read.made.partOf.get(cover.name);
    const chosen = read.groups.flatMap(({ covers }) => covers).flatMap(({ name, chosenBy }) => (nameKey(name) === nameKey(cover.name) ? (chosenBy?.question ?? []) : []));
    const asks = swapAsks(chosen, cover.selectedBy === undefined ? [] : [cover.selectedBy.question], inPlace, set);
    return { ...cover, ...(partOf === undefined ? {} : { partOf }), ...(asks.length === 0 ? {} : { asks }) };
  });
  return found;
}
