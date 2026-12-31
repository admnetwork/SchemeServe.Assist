import { hasChargeAmount } from "./units";
import type { QuestionSet } from "../../question-set/types";
import type { Cell, LeftText, OpenWords, RatingItem } from "./items";
import { eachParts, limitOf, limitWords, numberWords, oneParts, periodWords, sentencesOf, timesWords } from "./left-over";
import { SLICE_WORDS } from "./slices";
import { contentWords, HEADING_STEMS, isFree, minimumWords, namesIt, stemsOf } from "./price-words";
import { isUplift } from "./quote-types";
import type { GivenItem } from "./reply";
import { givesPrice, isProse, otherNumbers, ownersOf, priceSigns, saysNothing } from "./sentences";
import { questionWords, ratedQuestions } from "./questions";
import { canRefer, coverPhrase, rowCells } from "./source-words";

// The text of each price against what its rating item uses (slice 12 Part B Task 24). It reads each unit of the item, the next unit when no
// other item has it, and each other unit that names the cover. It takes away the words that the reading used: the answers, the headers, the
// names of the covers, the unit, the numbers, and the general words of a price. Each word that is left is for the person.
//
// - A number, a multiplier, a period, and "for each claim" have a question of their own, because the price is then almost surely wrong.
// - Each other text goes in one question for the scheme (left-texts.ts), so that the person has one list and no queue.
//
// It takes no part of a known word from the label of an item, because the model writes the label.

// before: the lines that introduce the unit. isRule: the reply gives the unit as a rule. refusal: why the model gave no item for it.
export type TextUnit = { id: string; sectionId: string; sectionTitle: string; text: string; header: readonly string[]; before: string; isRule: boolean; refusal?: string };
export type HeldItem = { item: RatingItem; given: GivenItem; unitIds: readonly string[] };
export type PriceTexts = {
  units: readonly TextUnit[];
  built: readonly HeldItem[];
  // The items that the rating does not have, each with its units.
  aside: readonly Omit<HeldItem, "item">[];
  // The units of the items that have a line of their own: a second item with the same numbers, and an item with a fault.
  named: ReadonlySet<string>;
  // The items that the rating does not have and that have a line of their own: aside, with a fault, or a repeat.
  absent: readonly Omit<HeldItem, "item">[];
  // The units of the items with no number whose text is with the item that has the number (normal-rate.ts).
  told: ReadonlySet<string>;
  // The names of all covers of the specification, also the ones with no price.
  covers: readonly string[];
  // The sentences that gave a default (choice.ts).
  defaults: readonly string[];
  set: QuestionSet;
};

const quoted = new Intl.ListFormat("en-GB");
const isRate = ({ basis }: RatingItem) => basis === "per-1000" || basis === "percent";
const amountsOf = (text: string) => numberWords(text).map(({ value }) => value);
const isNear = (a: number, b: number, steps: readonly number[]) => steps.some((step) => Math.abs(Math.abs(a - b) - step) < 1e-6);
const same = (a: string | null | undefined, b: string | null | undefined) => a?.trim().toLowerCase() === b?.trim().toLowerCase();

// Phrases that the rating does. The client chooses the cover, the price comes before the tax and the fee, and the unit is for each £1,000.
const WANTS = /\b(?:if|when|where|for clients? who|for a client who)\b((?:\s+[\w'’-]+){0,5}?)\s+(?:wants?|cho[os]\w*|select\w*|tak(?:es?|en)|requir\w*|request\w*|needs?|opts? for|adds?|added|buys?)\b/gi;
const TAX = String.raw`(?:ipt|insurance premium tax|(?:the |any )?(?:policy |administration |arrangement )?fees?)`;
const BEFORE_TAX = new RegExp(String.raw`\b(?:before|plus|excluding|exclusive of|net of|not including|subject to)\s+${TAX}(?:\s*(?:,|and|or)\s*${TAX})*\b`, "gi");
const UNIT = /\b(?:(?:for )?(?:each|every)|per)\s+(?:(?:gbp|£)\s?1,?000|thousand|mille|cent)\b/gi;
const FLOOR = /\b(?:never|not|no)\s+(?:be\s+|go\s+|fall\s+)?(?:less than|lower than|below|under)\b/gi;
// "31 to 90 days" is a band of a question.
const BAND = /(?<=\d\s?)\b(?:day|week|month|hour)s?\b/gi;
// The insurer is not the client: "when the insurer requires it" is a condition that the rating does not test.
const NOT_CLIENT = /\b(?:insurers?|underwriters?|we)\b/i;
// The switch decides if the fee has IPT, so the text of a fee keeps its words about a tax.
// "costs another £45" is the price of £45.
const ANOTHER = /\banother\s+(?=(?:£|GBP\s?)?\d)/gi;
const plainText = (text: string, { basis, factors }: RatingItem) => [WANTS, ANOTHER, ...(basis === "fee" ? [] : [BEFORE_TAX]), UNIT, ...(basis === "minimum" ? [FLOOR] : []), ...(factors.some(({ kind }) => kind === "range") ? [BAND] : [])].reduce((now, one) => now.replace(one, (all, middle) => (typeof middle !== "string" ? " " : NOT_CLIENT.test(middle) ? all : middle)), text);

// The words of each kind of item. The checks of the rows compare a loading, a discount, and a referral with the text (row-checks.ts).
const RANGE = "from to over under above below up more less than between and at least most exceed exceeds exceeding no";
const LOADING = "loading load loaded discount discounted reduction reduce reduced increase increased surcharge uplift more less higher lower off extra no";
const KIND: Partial<Record<RatingItem["basis"], string>> = { loading: LOADING, minimum: "minimum min smallest lowest least", fee: "administration admin", commission: "commission", tax: "ipt tax taxable" };
const TYPE = { "new-business": "new business", adjustment: "mta mid-term adjustment adjust change", renewal: "renewal renew renewed renewing" } as const;
// A price that is not a limit or a sum insured.
const MONEY = /(?:£|\bGBP\s?|€|\$)\s?\d/i;
const AMOUNT = new RegExp(`${MONEY.source}|\\d\\s?%`, "i");
const PRICE = /\b(?:premiums?|prices?|costs?|charges?|rates?|loadings?|discounts?)\b/i;
const LIMIT = /\b(?:limits?|sums? insured|excess(?:es)?|indemnity|maximum|up to|more than|less than|exceed\w*)\b/i;
const EXPIRING = /\b(?:expiring|existing|previous|last year['’]s)\s+(?:premium|price|rate)s?\b/i;

const ADDS = /\b(?:add(?:s|ed)?|then)\b/i;
const OR_MORE = /(?:£|\bGBP\s?)?(\d[\d,.]*)\s?%?\s+(or more)\b/gi;

// The words that are left for the list. "or more" after a price of the item is not the end of a band.
function leftOf(text: string, item: RatingItem, known: ReadonlySet<string>, values: readonly number[]): string[] {
  const more = [...text.matchAll(OR_MORE)].flatMap(([, amount, words]) => (values.includes(Number(amount!.replace(/,/g, ""))) ? [words!] : []));
  return [...new Set([...contentWords(text, known), ...(item.basis === "minimum" ? minimumWords(text) : []), ...more])];
}
const FEE_TAX = 'The switch "IPT" says if the fee has IPT.';
const noteOf = ({ basis }: RatingItem, text: string) => (basis === "minimum" ? { note: ALL_COVERS.trim() } : basis === "fee" && /\b(?:ipt|insurance premium tax)\b/i.test(text) ? { note: FEE_TAX } : {});

const coverOf = ({ target, share }: RatingItem) => (target.kind === "cover" ? target.cover : share?.cover);

// What an item uses. key is the first cell of a row, when the answers of the case choose the row.
function usesOf({ item, given }: HeldItem, set: QuestionSet, units: ReadonlyMap<string, TextUnit>, { unitIds }: HeldItem) {
  const { textOf } = questionWords(set);
  const questions = ratedQuestions(set);
  const asks = (item.factors.length > 0 && item.share === undefined) || item.choice !== undefined;
  const keys = asks ? unitIds.flatMap((id) => rowCells(units.get(id)?.text ?? "")[0] ?? []) : [];
  const answers = [...item.factors.map(({ question }) => question), ...(item.each === undefined ? [] : [item.each])].flatMap((question) => [textOf(question), question.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " "), ...(questions.get(question)?.answers ?? [])]);
  const values = item.cells.flatMap((cell) => (cell.state === "built" ? [Number(cell.value)] : []));
  const refers = item.cells.some((cell) => cell.state === "refer" || (cell.state === "built" && cell.alsoRefers)) ? ["refer refers referred referral underwriter approval approve look looks review contact ask check discuss"] : [];
  const kind = [KIND[item.basis] ?? "", item.bands?.used === "slices" ? SLICE_WORDS : "", ...(item.basis === "fixed" && values.includes(0) ? ["included inclusive free nil no"] : []), ...(item.choice === undefined ? [] : ["choice choose selection"]), TYPE[item.appliesTo ?? "new-business"], ...(asks || item.share !== undefined ? ["no none not"] : []), ...(item.factors.some((one) => one.kind === "range") ? [RANGE] : []), ...(item.share?.on === undefined ? [] : [`before after with including ${LOADING}`])];
  // The names of the properties of a rate or a loading.
  const tables = item.basis === "fixed" ? [] : set.questionPages.flatMap(({ questions: all }) => all).filter(({ controlType }) => controlType === "MultiPage").flatMap(({ text, formName }) => [text ?? "", formName ?? "", "property"]);
  const phrase = item.theftExposedOnly || item.coverWords !== undefined ? unitIds.flatMap((id) => coverPhrase(units.get(id)?.text ?? "") ?? []) : [];
  // The header of a factor, also of one that has its own question (factor-words.ts).
  if (item.isFactor || (item.basis === "loading" && item.asks !== undefined)) kind.push("factor multiplier multiply");
  const words = [...answers, ...(item.source.header ?? []), coverOf(item) ?? "", ...(item.covers ?? []), ...refers, ...kind, ...tables, ...phrase];
  const known = [...answers, ...(item.source.header ?? []), coverOf(item) ?? "", ...(item.covers ?? []), ...keys, ...(item.choice === undefined ? [] : item.cells.map(({ label }) => label))].join("\n");
  // The same without the header, for the check of the header itself.
  const bareStems = new Set(stemsOf([...answers, ...(coverOf(item) ?? "").split("\n"), ...(item.covers ?? []), ...refers, ...kind, ...tables, ...phrase].join("\n")));
  const bareNumbers = amountsOf([...answers, ...keys].join("\n"));
  const ends = item.cells.flatMap(({ when }) => when.flatMap((match) => (match.kind === "range" ? [match.from, match.to] : []))).flatMap((end) => (end === undefined ? [] : [Number(end)]));
  const whole = item.basis === "per-1000" ? [1000] : item.basis === "percent" ? [100] : [];
  // The build takes out a row for a client who does not want the cover.
  const read = given.cells.flatMap(({ value }) => (value === null ? [] : [Number(value)]));
  return { bare: { stems: bareStems, numbers: [...values, ...given.cells.flatMap(({ value }) => (value === null ? [] : [Number(value)])), ...whole, ...bareNumbers] }, answers, keys, values, ends, numbers: [...values, ...read, ...whole, ...(item.bands?.sizes ?? []), ...amountsOf(known)], stems: new Set(stemsOf(words.join("\n"))), tables: new Set(stemsOf(tables.join("\n"))) };
}
type Uses = ReturnType<typeof usesOf>;

const usesNumber = ({ numbers, ends }: Uses, value: number) => numbers.some((one) => isNear(one, value, [0])) || ends.some((one) => isNear(one, value, [0, 0.01, 1]));

// The parts of a sentence that change its price in a known way, and that the item does not use.
function strongIn(sentence: string, { basis, share, factors, each: number }: RatingItem, uses: Uses, others: readonly Uses[]): string[] {
  const isKnown = (word: string) => stemsOf(word).every((one) => uses.stems.has(one));
  const isRow = factors.length > 0 || basis === "loading";
  // A rate and a loading work on each property.
  const each = [...eachParts(sentence), ...oneParts(sentence, isRow)].filter(({ thing }) => share === undefined && !((number !== undefined && isKnown(thing)) || basis === "per-1000" || basis === "percent" || (isRow && uses.tables.has(stemsOf(thing)[0] ?? ""))));
  // "P1" is the name of a class, and "x1.15" is a number.
  const isName = (start: number) => /\d/.test(sentence[start] ?? "") && /[a-z]$/i.test(sentence.slice(0, start)) && !/(?:\b[x×]|\b(?:GBP|EUR|USD))$/i.test(sentence.slice(0, start));
  const numbers = numberWords(sentence).filter(({ value, start }) => !isName(start) && !usesNumber(uses, value) && !others.some((one) => usesNumber(one, value)));
  return [...new Set([...numbers.map(({ text }) => text), ...each.map(({ words }) => words), ...[...timesWords(sentence), ...periodWords(sentence)].filter((word) => !isKnown(word) && !each.some(({ words }) => words.includes(word)))])];
}

const DOES = "Use the price without these words";
const ALL_COVERS = "The minimum of the rating is on the premium of all covers together.";
const cleanOf = (text: string) => text.replace(/[.;]$/, "");
export const wordsQuestion = (text: string, left: readonly string[], { basis }: Pick<RatingItem, "basis">): OpenWords => ({
  reason: `The specification says: "${cleanOf(text)}". The rating does not use ${quoted.format([...new Set(left)].map((word) => `"${word}"`))}.${basis === "minimum" ? ` ${ALL_COVERS}` : ""}`,
  does: DOES,
  said: { text: cleanOf(text), words: [...new Set(left)] },
});
const upliftQuestion = (text: string, left: readonly string[]): OpenWords => ({
  reason: `The specification says: "${cleanOf(text)}". The rating uses the current rates${left.length === 0 ? "" : `, and not ${quoted.format(left.map((word) => `"${word}"`))}`}. It then adds the uplift.`,
  does: "Put the uplift on the current rates",
});

// Words that each specification and each table uses, so they do not show that a cover belongs to a table.
const GENERAL = new Set(["cover", "premium", "price", "cost", "charge", "insured", "insurance", "value", "detail", "question", "policy", "each", "with", "their", "that", "this"]);
export const nounsOf = (text: string) => stemsOf(text).filter((word) => word.length > 3 && !/\d/.test(word) && !GENERAL.has(word));

// A cover can belong to the things of a table, such as the vehicles. The text must then say that a fixed price is for the policy.
function thingOf(item: RatingItem, own: readonly TextUnit[], set: QuestionSet): OpenWords[] {
  const cover = coverOf(item);
  const prices = item.cells.flatMap((cell: Cell) => (cell.state === "built" && Number(cell.value) > 0 ? [cell.value] : []));
  if (item.basis !== "fixed" || item.each !== undefined || cover === undefined || prices.length === 0) return [];
  if (own.some(({ text, header, before }) => /\bpolic(?:y|ies)\b/i.test([text, ...header, before].join("\n")))) return [];
  const words = new Set([cover, ...own.map(({ text }) => text)].flatMap(nounsOf));
  const { textOf } = questionWords(set);
  const table = set.questionPages.flatMap(({ questions }) => questions).filter(({ controlType, formName }) => controlType === "MultiPage" && formName !== null).map(({ formName }) => textOf(formName!)).find((text) => nounsOf(text).some((word) => words.has(word)));
  if (table === undefined) return [];
  return [{ reason: `The text does not say that the price of ${cover} is for the policy, and ${cover} can be for each row of "${table}".`, does: "Charge it one time for each policy" }];
}

const tableKey = ({ sectionId, header, text }: TextUnit) => (header.length > 0 && rowCells(text).length > 0 ? JSON.stringify([sectionId, header]) : undefined);
const columnsOf = (text: string) => text.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
const isEmpty = (cell: string) => !/[a-z0-9]/i.test(cell);

// The columns of a table with no price in any row, such as "Notes". A column that names answers, such as the hull, is not one.
function noteColumns(rows: readonly TextUnit[], held: HeldItem, uses: Uses): number[] {
  const { factors, choice } = held.item;
  if (factors.length === 0 && choice === undefined) return [];
  const cells = rows.map(({ text }) => columnsOf(text));
  const width = Math.max(0, ...cells.map((one) => one.length));
  const isPrice = (cell: string) => MONEY.test(cell) || /\d\s?%/.test(cell) || /^refer(?:ral)?$/i.test(cell) || isFree(cell) || (/^[\d.,]+$/.test(cell) && amountsOf(cell).every((value) => usesNumber(uses, value)));
  const isAnswer = (cell: string) => uses.answers.some((answer) => same(answer, cell));
  return Array.from({ length: Math.max(0, width - 1) }, (_, at) => at + 1).filter((at) => cells.some((one) => !isEmpty(one[at] ?? "")) && !cells.some((one) => isPrice(one[at] ?? "") || isAnswer(one[at] ?? "")));
}

export type PriceWords = { openWords: OpenWords[]; leftTexts: LeftText[]; around: string[] };

const builtCells = ({ cells }: RatingItem, source?: string) => cells.flatMap((cell, index) => (cell.state === "built" && (source === undefined || cell.source === source) ? [index] : []));
// The rows with the price of a text. A text with no price of its own is about each price of the item.
const cellsOf = (item: RatingItem, source: string) => { const own = builtCells(item, source); return own.length > 0 ? own : builtCells(item); };

// The title of the section and the line above the unit. The number of a title is not a price.
const titleWords = (title: string) => title.replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, "");
const introOf = ({ before, sectionTitle }: TextUnit) => before.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.includes("|") && !line.startsWith("#") && line !== sectionTitle.trim()).at(-1);

// The words around the prices of a table or a section: its title, the line above, and the header. Each table and each section has one entry, at
// its first item with a price. skip gets each unit that is a line above, so that nobody sees it two times.
function framesOf(units: readonly TextUnit[], built: readonly HeldItem[], uses: ReadonlyMap<HeldItem, Uses>, covers: readonly string[], skip: (unit: TextUnit) => void): Map<HeldItem, PriceWords> {
  const found = new Map<HeldItem, PriceWords>(built.map((held) => [held, { openWords: [], leftTexts: [], around: [] }]));
  const taken = new Set(built.flatMap(({ unitIds }) => unitIds));
  const places = new Map<string, TextUnit[]>();
  for (const unit of units) {
    const key = tableKey(unit) ?? unit.sectionId;
    if (built.some(({ item, unitIds }) => unitIds.includes(unit.id) && builtCells(item, unit.text).length > 0)) places.set(key, [...(places.get(key) ?? []), unit]);
  }
  const seen = new Set<string>();
  for (const own of places.values()) {
    const held = built.filter(({ unitIds }) => own.some(({ id }) => unitIds.includes(id)));
    const priced = held.filter(({ item }) => item.cells.some(({ state }) => state === "built"));
    const [first] = priced;
    const [unit] = own;
    if (first === undefined || unit === undefined) continue;
    const all = held.map((one) => uses.get(one)!);
    const stems = new Set([...all.flatMap(({ bare }) => [...bare.stems]), ...stemsOf(covers.join("\n"))]);
    const mine: Uses = { ...uses.get(first)!, stems, numbers: all.flatMap(({ bare }) => bare.numbers), ends: all.flatMap(({ ends }) => ends) };
    const notes = new Set(tableKey(unit) === undefined ? [] : noteColumns(units.filter((one) => tableKey(one) === tableKey(unit)), first, mine));
    const intros = [...new Set(own.flatMap((one) => introOf(one) ?? []))].filter((line) => !units.some(({ id, text }) => taken.has(id) && text.includes(line)));
    // The first column has the names of the rows, such as "Limit". So only a limit or a number of its header counts.
    const header = unit.header.flatMap((cell, at) => (isEmpty(cell) || notes.has(at) ? [] : [{ cell: cell.trim(), isName: at === 0 }]));
    const headingStems = new Set([...stems, ...HEADING_STEMS]);
    const parts = [
      { isIntro: false, text: unit.sectionTitle.trim(), words: [{ cell: titleWords(unit.sectionTitle), isName: false }] },
      ...intros.map((text) => ({ isIntro: true, text, words: [{ cell: text, isName: false }] })),
      ...(tableKey(unit) === undefined ? [] : [{ isIntro: false, text: header.map(({ cell }) => cell).join(" | "), words: header }]),
    ].map(({ isIntro, text, words }) => {
      const strong = words.flatMap(({ cell }) => strongIn(plainText(cell, first.item), first.item, mine, []));
      // A table can have a cover, a minimum, and a fee, and each one reads the words in its own way.
      const leftWith = (known: ReadonlySet<string>) => [...new Set(priced.flatMap(({ item }) => words.flatMap(({ cell, isName }) => { const plain = plainText(cell, item); return isName ? limitWords(plain) : leftOf(plain, item, known, []); })))];
      // A line above such as "Default renewal rules:" is a heading when it has no other word. With another word, or with no colon, each word counts.
      const inHeading = leftWith(headingStems);
      const left = isIntro && !(text.endsWith(":") && inHeading.length === 0) ? leftWith(stems) : inHeading;
      return { text, strong, left };
    }).filter(({ strong, left }) => strong.length + left.length > 0);
    for (const { item } of priced) found.get(priced.find((one) => one.item === item)!)!.around.push(...parts.map(({ text }) => text));
    for (const { id, text, sectionId, sectionTitle, ...rest } of units) if (sectionId === unit.sectionId && parts.some((part) => part.text === text.trim())) skip({ id, text, sectionId, sectionTitle, ...rest });
    const fresh = parts.filter(({ text }) => !seen.has(`${unit.sectionId} ${text}`));
    fresh.forEach(({ text }) => seen.add(`${unit.sectionId} ${text}`));
    const target = found.get(first)!;
    target.openWords.push(...fresh.filter(({ strong }) => strong.length > 0).map(({ text, strong }) => wordsQuestion(text, strong, first.item)));
    const rest = fresh.filter(({ strong }) => strong.length === 0);
    const words = [...new Set(rest.flatMap(({ left }) => left))];
    if (rest.length > 0) target.leftTexts.push({ section: unit.sectionTitle, text: rest.map(({ text }) => text).join(" / "), words, cells: builtCells(first.item), ...limitOf(words) });
  }
  return found;
}

// The open words of each item, by the id of the item. A sentence comes one time only, also when two items have it.
export function openWords({ units, built, aside, absent, named, told, covers, defaults, set }: PriceTexts): { found: Map<string, PriceWords>; noItem: LeftText[] } {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const uses = new Map(built.map((one) => [one, usesOf(one, set, byId, one)]));
  const holders = (id: string) => built.filter(({ unitIds }) => unitIds.includes(id));
  // The items of each sentence of a paragraph with more than one item.
  const owners = new Map(units.flatMap((unit) => {
    const all = [...holders(unit.id).map((one) => ({ one: one as HeldItem | Omit<HeldItem, "item">, given: one.given })), ...absent.filter(({ unitIds }) => unitIds.includes(unit.id)).map((one) => ({ one, given: one.given }))];
    return isProse(unit.text) && (all.length > 1 || (all.length > 0 && holders(unit.id).length === 0)) ? [[unit.id, new Map(ownersOf(unit.text, all).map(({ sentence, owners: own }) => [sentence, own]))] as const] : [];
  }));
  const isOf = (unit: TextUnit, sentence: string, held: HeldItem) => owners.get(unit.id)?.get(sentence)?.includes(held) ?? true;
  const seen = new Set<string>();
  // The sentences that a price read in full.
  const read = new Set<string>();
  const found = new Map<string, PriceWords>();
  const skipped = new Set<string>();
  const frames = framesOf(units, built, uses, covers, ({ id }) => skipped.add(id));
  for (const held of built) {
    const { item, given, unitIds } = held;
    // An item with no number has no price that can be wrong.
    if (!item.cells.some(({ state }) => state === "built")) continue;
    const own = units.filter(({ id }) => unitIds.includes(id));
    const mine = uses.get(held)!;
    const cover = coverOf(item);
    const names = [...(cover === undefined ? [] : [cover]), ...(item.basis === "minimum" ? ["minimum"] : [])];
    const isNamed = (text: string) => names.some((name) => namesIt(text, name));
    const isOfOther = (text: string) => covers.some((name) => !same(name, cover) && namesIt(text, name)) && !isNamed(text);
    // An item that the rating does not have, for another cover or for another type of quote, has its own line in the hand over.
    const isElsewhere = (id: string) => aside.some((one) => one.unitIds.includes(id) && (one.given.appliesTo !== given.appliesTo || !same(one.given.cover, given.cover) || (given.cover === null && one.given.basis !== given.basis)));
    const isTaken = (unit: TextUnit) => told.has(unit.id) || holders(unit.id).length > 0 || isElsewhere(unit.id) || (unit.isRule && canRefer(unit.text));
    // "Then add the optional covers" after a minimum.
    const isAdded = ({ text }: TextUnit) => item.basis === "minimum" && ADDS.test(text) && [...covers, "cover"].some((name) => namesIt(text, name));
    const last = units.findIndex(({ id }) => id === own.at(-1)?.id);
    const section = own.at(-1)?.sectionId;
    const near = units.filter((unit, index) => unit.sectionId === section && !isTaken(unit) && (isNamed(unit.text) || (index === last + 1 && tableKey(unit) === undefined && (isAdded(unit) || !isOfOther(unit.text)))));
    // A price of the cover in another section.
    const far = cover === undefined ? [] : units.filter((unit) => unit.sectionId !== section && !unit.isRule && !isTaken(unit) && namesIt(unit.text, cover) && AMOUNT.test(unit.text) && !LIMIT.test([unit.sectionTitle, ...unit.header, unit.text].join("\n")) && !canRefer(unit.text));
    const words = frames.get(held)!;
    // Each row of its table must be in an item, also when its numbers are the numbers of another row.
    for (const table of new Set(own.flatMap((unit) => tableKey(unit) ?? []))) {
      const lost = units.filter((unit) => tableKey(unit) === table && holders(unit.id).length === 0 && !named.has(unit.id) && !aside.some(({ unitIds: ids }) => ids.includes(unit.id)) && (rowCells(unit.text).slice(1).some((cell) => (item.factors.length > 0 ? /\d/ : AMOUNT).test(cell) || isFree(cell)) || (item.factors.length > 0 && !unit.isRule)));
      for (const unit of lost) {
        if (seen.has(`row ${unit.id}`)) continue;
        seen.add(`row ${unit.id}`);
        words.openWords.push({ reason: `The table has the row "${rowCells(unit.text).join(" | ")}", and no price of the rating uses it.`, does: "Use the table without this row" });
      }
    }
    const noted = new Set<string>();
    for (const unit of [...own, ...near, ...far].filter(({ id }) => !skipped.has(id))) {
      const others = holders(unit.id).filter((one) => one !== held).map((one) => ({ ...uses.get(one)!, held: one }));
      const elsewhere = aside.filter((one) => one.unitIds.includes(unit.id) && isElsewhere(unit.id)).flatMap((one) => one.given.cells.flatMap(({ value }) => (value === null ? [] : [Number(value)])));
      const isSkipped = (cell: string) => amountsOf(cell).length > 0 && amountsOf(cell).every((value) => elsewhere.includes(value));
      const table = own.includes(unit) ? tableKey(unit) : undefined;
      const rows = table === undefined ? [] : units.filter((one) => tableKey(one) === table);
      const notes = noteColumns(rows, held, mine);
      if (table !== undefined && notes.length > 0 && !noted.has(table) && !seen.has(table)) {
        noted.add(table);
        seen.add(table);
        const list = rows.flatMap(({ text }) => { const cells = columnsOf(text); const note = notes.flatMap((at) => (isEmpty(cells[at] ?? "") ? [] : [cells[at]!])).join(", "); return note === "" ? [] : [{ row: cells[0] ?? "", note, cells: builtCells(item, text) }]; });
        const open = [...new Set(list.flatMap(({ note }) => contentWords(note, mine.stems)))];
        words.leftTexts.push({ section: unit.sectionTitle, text: list.map(({ row, note }) => `${row}: ${note}`).join("; "), words: open, cells: builtCells(item), ...limitOf(open), notes: list });
      }
      const isRow = rowCells(unit.text).length > 0;
      // A cell with no number that already has its own question, such as "to be agreed".
      const isOpen = item.cells.some(({ source, state }) => state === "decision" && source === unit.text);
      const cells = columnsOf(unit.text).filter((cell, at) => !isEmpty(cell) && !notes.includes(at) && !(isOpen && at > 0 && !/\d/.test(cell)));
      // The name of the row of a choice is the name that the person sees.
      // An answer chooses this row, so "Required" and "Not required" in its first cell say only what the answer says. "Required by the insurer" says more.
      const isChosen = own.includes(unit) && given.cells.some(({ unitId, when }) => unitId === unit.id && when.some((match) => match.answers !== null && match.answers.length > 0));
      const rowName = isChosen ? columnsOf(unit.text)[0] : undefined;
      const rowText = cells.filter((cell, at) => !(at === 0 && item.choice !== undefined && own.includes(unit)) && !isSkipped(cell)).map((cell, at) => (at === 0 && cell === rowName ? cell.replace(/\b(?:not\s+)?required\b(?!\s+by\b)/gi, " ") : cell)).join(" | ");
      const parts = isRow ? [{ text: rowCells(unit.text).join(" | "), words: rowText }] : sentencesOf(unit.text).filter((text) => isOf(unit, text, held)).map((text) => ({ text, words: text }));
      for (const { text, words: raw } of parts) {
        // The other items of the paragraph explain only their own sentences.
        const beside = others.filter(({ held: other }) => isOf(unit, text, other));
        const key = `${unit.id}\n${text}`;
        const values = amountsOf(raw);
        const isOther = beside.length > 0 && values.length > 0 && !values.some((value) => mine.values.includes(value)) && !isNamed(raw) && values.some((value) => beside.some((one) => one.values.includes(value)));
        if (seen.has(key) || isOther || defaults.includes(text)) continue;
        const plain = plainText(raw, item);
        const strong = strongIn(plain, item, mine, beside);
        // The words of another item with the same text are not open.
        const known = new Set([...mine.stems, ...beside.flatMap(({ stems }) => [...stems])]);
        const isPriceText = own.includes(unit) || PRICE.test(plain) || AMOUNT.test(plain) || isAdded(unit);
        if (isPriceText || limitWords(plain).length > 0) read.add(key);
        const added = isAdded(unit) ? (plain.match(new RegExp(ADDS.source, "gi")) ?? []) : [];
        const left = isPriceText ? [...new Set([...leftOf(plain, item, known, mine.values), ...added])] : limitWords(plain);
        if (strong.length + left.length === 0) continue;
        seen.add(key);
        if (isUplift(item) && own.includes(unit)) words.openWords.push(upliftQuestion(text, [...strong, ...(EXPIRING.exec(text) ?? [])]));
        else if (strong.length > 0) words.openWords.push(wordsQuestion(text, strong, item));
        else words.leftTexts.push({ section: unit.sectionTitle, text: cleanOf(text), words: [...new Set(left)], cells: cellsOf(item, unit.text), ...limitOf(left), ...noteOf(item, text) });
      }
    }
    if (item.otherCases !== undefined) {
      // The question about the other case has the text of the item, so the list does not have it too.
      const texts = new Set(own.flatMap(({ id, text }) => [...(rowCells(text).length > 0 ? [rowCells(text).join(" | ")] : []), ...sentencesOf(text).filter((one) => owners.get(id)?.get(one)?.includes(held) ?? true)].map(cleanOf)));
      const mineAt = words.leftTexts.findIndex((one) => one.notes === undefined && texts.has(one.text));
      if (item.basis === "commission") words.leftTexts = words.leftTexts.filter((one) => one.notes !== undefined || !texts.has(one.text));
      else if (mineAt !== -1) words.leftTexts[mineAt] = { ...words.leftTexts[mineAt]!, isOther: true };
      else words.leftTexts.push({ section: own[0]?.sectionTitle ?? "", text: [...texts][0] ?? item.label, words: [], cells: builtCells(item), isOther: true });
    }
    words.openWords.push(...thingOf(item, own.map((unit) => (owners.has(unit.id) ? { ...unit, text: sentencesOf(unit.text).filter((text) => isOf(unit, text, held)).join("\n") } : unit)), set));
    if (words.openWords.length + words.leftTexts.length + words.around.length > 0) found.set(item.id, words);
  }
  // Each sentence of a section with prices that no price uses. It has the name of its section, because it is about no price that the rating has.
  const isPriced = (one: object) => "item" in one && (one as HeldItem).item.cells.some(({ state }) => state === "built");
  const absentOf = (id: string) => absent.filter(({ unitIds }) => unitIds.includes(id));
  const priceSections = new Set(units.filter(({ id }) => holders(id).length + absentOf(id).length > 0).map(({ sectionId }) => sectionId));
  const isLeft = (unit: TextUnit) => priceSections.has(unit.sectionId) && rowCells(unit.text).length === 0 && !unit.isRule && !told.has(unit.id) && !named.has(unit.id) && !skipped.has(unit.id);
  // With no item that gives a price, no section has one. Then each sentence with a price that the model refused has its line, also a rule.
  const hasPrice = built.some(({ item }) => item.basis !== "tax" && item.basis !== "commission");
  const isRefused = (unit: TextUnit) => !hasPrice && unit.refusal !== undefined && !told.has(unit.id) && !named.has(unit.id);
  // An amount beside a word for a charge has a line in each section, also when the model says that the sentence is about another subject.
  const isLost = (unit: TextUnit) => unit.refusal !== undefined && !told.has(unit.id) && !named.has(unit.id) && sentencesOf(unit.text).some(hasChargeAmount);
  const noItem = units.flatMap((unit): LeftText[] => {
    if (rowCells(unit.text).length > 0) return [];
    const byOwner = owners.get(unit.id);
    const isHeld = holders(unit.id).length > 0;
    const all = absentOf(unit.id);
    if (byOwner === undefined && (isHeld || (all.length === 0 && !isLeft(unit) && !isRefused(unit) && !isLost(unit)))) return [];
    return sentencesOf(unit.text).flatMap((sentence): LeftText[] => {
      const own = byOwner === undefined ? all : (byOwner.get(sentence) ?? []);
      if (own.some(isPriced) || defaults.includes(sentence) || read.has(`${unit.id}\n${sentence}`)) return [];
      // A section with an item that is not in the rating shows each of its sentences, and another section only the ones with a price.
      if (own.length === 0 && !isLeft(unit) && !(isRefused(unit) ? givesPrice(sentence) : hasChargeAmount(sentence))) return [];
      const words = own.length === 0 ? priceSigns(sentence) : otherNumbers(sentence, own.map(({ given }) => given));
      if (own.length === 0 ? saysNothing(sentence) : words.length === 0) return [];
      const marked = [...new Set(words)];
      return [{ section: unit.sectionTitle, text: cleanOf(sentence), words: marked, cells: [], ...(own.length === 0 && (isRefused(unit) || (isLost(unit) && !isLeft(unit))) ? { note: unit.refusal } : {}), ...(marked.length === 0 ? { isPlain: true as const } : limitOf([...marked, ...limitWords(sentence)])) }];
    });
  });
  return { found, noItem };
}
