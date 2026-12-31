import { shownWhen } from "../rules/shown-when";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { conflict, holes } from "./coverage";
import { choiceText } from "./choice";
import { clashOf } from "./item-clash";
import { otherCasesText } from "./normal-rate";
import { leftTexts } from "./left-texts";
import type { Basis, Cover, LeftText, Match, RatingItem, RatingSpec } from "./items";
import { itemsFor, QUOTE_TYPE_LIST } from "./quote-types";
import { ratedQuestions, stepOf, type RatedQuestion } from "./questions";
import { closedText } from "./band-gaps";
import { coverQuestions, rowChecks } from "./row-checks";
import { isFree } from "./price-words";
import { countAsk } from "./row-count";
import { areSlices, bandsAsk, sliceFormula } from "./slices";
import { numbersIn, PLAIN_NUMBER } from "./source-numbers";
import { headerNumbers, isBeside, unitCheck } from "./source-units";

// The checks of the rating items, slice 12 Part B Task 15. Spec: "The steps", steps 3 and 4. A fault stops the build, and
// it goes back to the reader. An open decision goes to the person. No answer gets a price of zero with no word about it.

export type FaultKind =
  | "same-id"
  | "unknown-cover"
  | "unknown-question"
  | "unknown-answer"
  | "zero-answer"
  | "bad-sum-insured"
  | "wrong-factor"
  | "wrong-cell"
  | "bad-number"
  | "not-in-source"
  | "overlap"
  | "no-cell"
  | "no-rate"
  | "same-cover"
  | "same-target"
  | "wrong-target"
  | "wrong-unit"
  | "other-table"
  | "not-as-text";

// item: the id of the rating item, or the name of the cover.
export type ItemFault = { item: string; kind: FaultKind; message: string };
// does: what the rating does when the person agrees, as the words of a button. Undefined: the rating uses the value.
// blocks: the rating has no safe default, so the import waits for the answer.
// texts: the list of a question about more than one price (left-texts.ts).
// bands: the question about the rates of bands (slices.ts). It has two answers, and "does" is the first one.
// idle: the texts that seem to change no price (no-price-texts.ts). One answer is for all of them.
// agreeTo: what the agreement holds, when it is more than the reason.
// sums: the items of the question about the limits of slices (slice-sums.ts). It has two answers too.
export type IdleText = { key: string; label: string; text: string; reason: string };
export type OpenDecision = { item: string; label: string; reason: string; does?: string; blocks?: true; bands?: true; sums?: string[]; texts?: ({ item: string; label: string } & LeftText)[]; idle?: IdleText[]; agreeTo?: string };
export type ItemCheck = { faults: ItemFault[]; decisions: OpenDecision[] };

type Questions = ReadonlyMap<string, RatedQuestion>;

function coverFaults(cover: Cover, questions: Questions): ItemFault[] {
  const fault = (kind: FaultKind, message: string): ItemFault[] => [{ item: cover.name, kind, message }];
  const sum = cover.sumInsured === undefined ? undefined : questions.get(cover.sumInsured);
  if (cover.sumInsured !== undefined && sum?.controlType !== "Money") return fault("bad-sum-insured", `${cover.sumInsured} is not a money question.`);
  if (cover.selectedBy === undefined) return [];
  const { question, answer } = cover.selectedBy;
  const chosen = questions.get(question);
  if (chosen === undefined) return fault("unknown-question", `The question set has no question ${question}.`);
  if (cover.sumInsured === undefined && chosen.table !== undefined) return fault("wrong-target", `${question} is a question of each property, and ${cover.name} has a fixed price for the policy.`);
  if (sum !== undefined && sum.table === undefined && chosen.table !== undefined) return fault("wrong-target", `${question} is a question of each property, and the sum insured of ${cover.name} is for the policy.`);
  if (hasZero(chosen)) return fault("zero-answer", zeroText(question));
  return chosen.answers.includes(answer) ? [] : fault("unknown-answer", `${question} has no answer ${answer}.`);
}

// RateTable.CheckConditionMatch: a condition with no range is stored with the range 0 to 0 (F4 in engine-facts.ts).
const hasZero = ({ answers }: RatedQuestion) => answers.some((answer) => Number(answer) === 0);
const zeroText = (question: string) => `${question} has the answer 0, and SchemeServe matches it to each condition.`;

const isRate = (basis: Basis) => basis === "per-1000" || basis === "percent" || basis === "fixed";
// The table of the first cover with a sum insured of each property. A cover with a fixed price, or with a sum of the policy, has none.
const tableOf = (covers: readonly Cover[], questions: Questions) => covers.flatMap(({ sumInsured }) => (sumInsured === undefined ? [] : (questions.get(sumInsured)?.table ?? [])))[0];
const isPolicyNumber = (basis: Basis) => basis === "minimum" || basis === "fee" || basis === "commission" || basis === "tax";

// The faults of the covers together. A cover with no rate item is free, and both price calculations then agree.
function coversFaults({ covers, items }: RatingSpec, questions: Questions): ItemFault[] {
  const names = covers.map(({ name }) => name.toLowerCase());
  const table = tableOf(covers, questions);
  return covers.flatMap((cover, index): ItemFault[] => {
    const own = cover.sumInsured === undefined ? undefined : questions.get(cover.sumInsured)?.table;
    return [
      ...coverFaults(cover, questions),
      ...(names.indexOf(names[index]) === index ? [] : [{ item: cover.name, kind: "same-cover" as const, message: `Two covers have the name ${cover.name}.` }]),
      ...(own === undefined || own === table ? [] : [{ item: cover.name, kind: "other-table" as const, message: `The sum insured of ${cover.name} is in the table ${own}, and the first cover uses the table ${table}. Assist can use one table only.` }]),
      ...(items.some(({ basis, target }) => isRate(basis) && target.kind === "cover" && target.cover === cover.name) ? [] : [{ item: cover.name, kind: "no-rate" as const, message: `No rate item gives the price of ${cover.name}.` }]),
    ];
  });
}

// The target of an item must be one that the rating can use. A fault here would drop the item with no word, or change the whole policy.
function targetFault({ basis, target, factors, cells }: RatingItem): { kind: FaultKind; message: string } | undefined {
  if (isRate(basis) && target.kind !== "cover") return { kind: "wrong-target", message: "A rate needs a cover as its target." };
  if (basis === "loading" && target.kind === "cover") return { kind: "wrong-target", message: "A loading has the policy as its target, and its covers in the list of covers." };
  if (!isPolicyNumber(basis) || !cells.some(({ state }) => state === "built")) return undefined;
  if (target.kind === "cover") return { kind: "wrong-target", message: `Assist cannot build a ${basis} for one cover.` };
  return factors.length === 0 ? undefined : { kind: "wrong-factor", message: `Assist cannot build a ${basis} that depends on an answer.` };
}

// The faults of the numbers of one match. "over 50" gives 50.01, and "under 10,000" gives 9,999.99. So the number one step
// away can be the number of the text, but only when the text has such a word.
function rangeFaults(match: Extract<Match, { kind: "range" }>, step: number, source: RatingItem["source"], own: ReadonlySet<number>, above: ReadonlySet<number>): { kind: FaultKind; message: string }[] {
  const given = numbersIn(source.text);
  if (match.from !== undefined && match.to !== undefined && Number(match.from) > Number(match.to)) return [{ kind: "wrong-cell", message: `The band from ${match.from} to ${match.to} ends before it starts.` }];
  return ([["from", -step], ["to", step]] as const).flatMap(([end, shift]): { kind: FaultKind; message: string }[] => {
    const text = match[end];
    if (text === undefined) return [];
    if (!PLAIN_NUMBER.test(text)) return [{ kind: "bad-number", message: `${text} is not a plain number.` }];
    const value = Number(text);
    return value === 0 || own.has(value) || given.has(value) || above.has(value) || isBeside(end, Math.round((value + shift) * 10_000) / 10_000, source) ? [] : [{ kind: "not-in-source", message: `The source text does not give ${text}.` }];
  });
}

// The number after each band. The cell for the numbers above the last band starts there (higher-numbers.ts), and no text gives that number.
const numbersAfter = ({ cells }: RatingItem, at: number, step: number) => cells.flatMap(({ when }) => { const match = when[at]; return match?.kind === "range" && match.to !== undefined ? [Math.round((Number(match.to) + step) * 100) / 100] : []; });

function cellFaults(item: RatingItem, asked: readonly RatedQuestion[]): { kind: FaultKind; message: string }[] {
  const source = numbersIn(item.source.text);
  // The person gave these numbers in the editor, so the source text does not need to have them.
  const given = new Set((item.given ?? []).map(Number));
  // The band of a slice can start or end at a number that only the other slices give.
  const own = new Set([...given, ...(item.closedGaps ?? []).map(({ from }) => Number(from)), ...(item.bands?.used === "slices" ? (item.bands.ends ?? []).flatMap((end) => [end, Math.round((end + 0.01) * 100) / 100]) : [])]);
  return item.cells.flatMap((cell) => {
    const range = cell.when.findIndex((match, index) => match.kind === "range" && item.factors[index]?.kind === "answers");
    if (range !== -1) return [{ kind: "wrong-cell" as const, message: `The cell ${cell.label} gives a range for ${asked[range].name}. Its answers are: ${asked[range].answers.join(", ")}.` }];
    if (cell.when.length !== item.factors.length || cell.when.some((match, index) => match.kind !== "any" && match.kind !== item.factors[index].kind)) {
      return [{ kind: "wrong-cell" as const, message: `The cell ${cell.label} does not have one match for each factor.` }];
    }
    // A referral has no number, so no overlap shows this fault.
    if (cell.state === "refer" && item.factors.length > 0 && cell.when.every(({ kind }) => kind === "any")) {
      return [{ kind: "wrong-cell" as const, message: `The cell ${cell.label} refers and has no condition, so it refers each case.` }];
    }
    const faults = cell.when.flatMap((match, index): { kind: FaultKind; message: string }[] => {
      if (match.kind === "any") return [];
      if (match.kind === "range") return rangeFaults(match, stepOf(asked[index]) ?? 1, item.source, item.basis !== "loading" && item.bands === undefined ? own : new Set([...own, ...numbersAfter(item, index, stepOf(asked[index]) ?? 1)]), headerNumbers(item.source, cell.source ?? "", cell.state === "built" ? cell.value : undefined));
      return match.answers.filter((answer) => !asked[index].answers.includes(answer)).map((answer) => ({ kind: "unknown-answer", message: `${asked[index].name} has no answer ${answer}.` }));
    });
    if (cell.state !== "built") return faults;
    if (cell.discount && item.basis !== "loading") return [...faults, { kind: "wrong-cell" as const, message: `The cell ${cell.label} is a discount, and the item is not a loading.` }];
    if (!PLAIN_NUMBER.test(cell.value)) return [...faults, { kind: "bad-number" as const, message: `${cell.value} is not a plain number.` }];
    if (Number(cell.value) === 0 && item.basis === "fixed" && isFree(cell.source ?? item.source.text, item.target.kind === "cover" ? item.target.cover : "")) return faults;
    return given.has(Number(cell.value)) || source.has(Number(cell.value)) ? faults : [...faults, { kind: "not-in-source" as const, message: `The source text does not give ${cell.value}.` }];
  });
}

const UNIT_TEXT: Partial<Record<Basis, string>> = { "per-1000": "rates for each 1,000" };

// The questions of the factors with the answers that need a cell. The engine reads a rate only for a cover that the client wants, so the
// other answers of the question that chooses the cover need none.
function neededAnswers(item: RatingItem, asked: readonly RatedQuestion[], covers: readonly Cover[]): RatedQuestion[] {
  const cover = item.target.kind === "cover" ? item.target.cover : undefined;
  const chosen = covers.find(({ name }) => name === cover)?.selectedBy;
  return asked.map((one) => (chosen?.question === one.name ? { ...one, answers: [chosen.answer] } : one));
}

// A box with no tick has an empty answer, and a condition cannot test it. So a rate that asks for a tick has no price without one.
function tickGaps(item: RatingItem, asked: readonly RatedQuestion[]): string[] {
  if (!isRate(item.basis)) return [];
  return asked.filter(({ controlType, answers }, index) => parseControlType(controlType) === "CheckBox" && answers.length === 1 && item.cells.every(({ when }) => when[index].kind !== "any")).map(({ name }) => `No cell gives a rate when ${name} has no tick.`);
}

// The hole between two bands. With one question, the text names it.
const gapText = ({ basis, factors }: RatingItem, text: string) => `No row gives a ${basis === "loading" ? "loading" : "rate"} for ${text}${factors.length === 1 ? ` in ${factors[0].question}` : ""}.`;

function itemCheck(item: RatingItem, all: readonly Cover[], table: string | undefined, questions: Questions): ItemCheck {
  const covers = new Set(all.map(({ name }) => name));
  const stop = (...faults: { kind: FaultKind; message: string }[]): ItemCheck => ({ faults: faults.map((fault) => ({ item: item.id, ...fault })), decisions: [] });
  const named = [...(item.target.kind === "cover" ? [item.target.cover] : []), ...(item.covers ?? [])];
  const unknown = named.find((name) => !covers.has(name));
  if (unknown !== undefined) return stop({ kind: "unknown-cover", message: `No cover has the name ${unknown}.` });

  const target = targetFault(item);
  if (target !== undefined) return stop(target);
  const cover = all.find(({ name }) => item.target.kind === "cover" && name === item.target.cover);
  if (cover !== undefined && (item.basis === "fixed") !== (cover.sumInsured === undefined)) return stop({ kind: "wrong-target", message: item.basis === "fixed" ? `${cover.name} has a sum insured, so it cannot have a fixed price.` : `${cover.name} has no sum insured, so it cannot have a rate.` });

  const asked: RatedQuestion[] = [];
  for (const { question, kind } of item.factors) {
    const found = questions.get(question);
    if (found === undefined) return stop({ kind: "unknown-question", message: `The question set has no question ${question}.` });
    if (kind === "range" ? stepOf(found) === undefined : found.answers.length === 0) return stop({ kind: "wrong-factor", message: `${question} does not have ${kind === "range" ? "a number" : "a list of answers"}.` });
    if (hasZero(found)) return stop({ kind: "zero-answer", message: zeroText(question) });
    if (item.basis === "fixed" && found.table !== undefined) return stop({ kind: "wrong-factor", message: `${question} is a question of each property, and a fixed price is for the policy.` });
    // A sum of the policy has one rate, and not one for each property.
    if (cover?.sumInsured !== undefined && questions.get(cover.sumInsured)?.table === undefined && found.table !== undefined) return stop({ kind: "wrong-factor", message: `${question} is a question of each property, and the sum insured of ${cover.name} is for the policy.` });
    if (found.table !== undefined && table !== undefined && found.table !== table) return stop({ kind: "other-table", message: `${question} is in the table ${found.table}, and the covers use the table ${table}.` });
    asked.push(found);
  }

  if (item.each !== undefined) {
    const count = questions.get(item.each);
    if (item.basis !== "fixed" || count?.controlType !== "Number" || count.table !== undefined) return stop({ kind: "wrong-factor", message: `${item.each} is not a number question of the policy, so no fixed price can be for each one.` });
  }
  const sum = cover?.sumInsured;
  const faults = cellFaults(item, asked);
  if (faults.length > 0) return stop(...faults);
  if (item.bands?.used === "slices") {
    if (sum === undefined || !item.factors.some(({ question }) => question === sum) || !areSlices(item, sum)) return stop({ kind: "wrong-cell", message: "The slices of the sum insured do not follow each other from 0." });
    const open = item.cells.find((cell, index) => cell.state === "built" && sliceFormula(item, index, sum) === undefined);
    if (open !== undefined) return stop({ kind: "wrong-cell", message: `${open.label} needs a rate for each slice below it.` });
  }
  const pair = conflict(item, asked);
  if (pair) return stop({ kind: "overlap", message: `${pair[0].label} and ${pair[1].label} match the same answers, but they give different results.` });

  const rows = rowChecks(item, asked);
  if (rows.faults.length > 0) return stop(...rows.faults.map((message) => ({ kind: "not-as-text" as const, message })));

  const numbers = item.cells.flatMap((cell) => (cell.state === "built" && !item.given?.includes(cell.value) ? [cell.value] : []));
  const unit = numbers.length === 0 ? "agrees" : unitCheck(item.basis, item.source, numbers);
  const unitText = UNIT_TEXT[item.basis] ?? "percentages";
  if (unit === "conflict") return stop({ kind: "wrong-unit", message: `The source text does not give the numbers as ${isPolicyNumber(item.basis) && item.basis !== "tax" && item.basis !== "commission" ? "amounts" : unitText}.` });

  const { missing, gaps } = holes(item, neededAnswers(item, asked, all));
  return {
    faults: missing.map((text) => ({ item: item.id, kind: "no-cell", message: `No cell covers ${text}.` })),
    decisions: [
      ...item.cells.flatMap((cell) => (cell.state === "decision" ? [{ item: item.id, label: cell.label, reason: cell.reason }] : [])),
      ...gaps.map((text) => ({ item: item.id, label: item.label, reason: gapText(item, text), does: item.basis === "loading" ? "Give no loading" : "Give no rate", blocks: true as const })),
      ...[closedText(item)].flatMap((reason) => (reason === undefined ? [] : [{ item: item.id, label: item.label, reason, does: "Use the next band" }])),
      ...[choiceText(item, cover?.name ?? "")].flatMap((one) => (one === undefined ? [] : [{ item: item.id, label: item.label, ...one }])),
      ...[bandsAsk(item, sum, sentenceOf(item.source.text))].flatMap((one) => (one === undefined ? [] : [{ item: item.id, label: item.label, ...one }])),
      ...(item.bands?.used === "slices" && !item.bands.byPerson ? [{ item: item.id, label: item.label, reason: "Each rate is for its own slice of the sum insured. The premium adds the slices.", does: "Add the slices" }] : []),
      ...(item.each === undefined ? [] : [{ item: item.id, label: item.label, reason: item.eachAsk === undefined ? `The specification gives this premium for each one. The rating multiplies it by the answer of ${item.each}.` : `The specification says: "${item.eachAsk}". The rating multiplies the premium by the answer of ${item.each}. Say if it is the same number.`, does: "Use this number", ...(item.eachAsk === undefined ? {} : { blocks: true as const }) }]),
      // The commission changes no price of the client, so its other case does not stop the import. The other items are in the list of left-texts.ts.
      ...(item.basis === "commission" && item.otherCases !== undefined && item.cells.some(({ state }) => state === "built") ? [{ item: item.id, label: item.label, reason: `The specification says: "${sentenceOf(item.source.text)}". ${otherCasesText(item)}`, does: "Use one rate for each case" }] : []),
      // An item that only refers has no price that the words can change.
      ...(item.cells.some(({ state }) => state === "built") ? [...(item.asks ?? []), ...(item.openWords ?? [])] : []).map(({ said: _, ...one }) => ({ item: item.id, label: item.label, ...one, blocks: true as const })),
      ...tickGaps(item, asked).map((reason) => ({ item: item.id, label: item.label, reason, does: "Give no rate" })),
      ...rows.asked.map((one) => ({ item: item.id, ...one })),
      ...(unit === "silent" ? [{ item: item.id, label: item.label, ...silentText(item, numbers, unitText) }] : []),
    ],
  };
}

// 1.15 as a percentage changes the premium by almost nothing, and as a factor it adds 15%.
function silentText({ basis, share }: RatingItem, numbers: readonly string[], unitText: string): Pick<OpenDecision, "reason" | "does" | "blocks"> {
  const reason = `The source text does not say that the numbers are ${unitText}.`;
  if (basis !== "loading" || share !== undefined) return { reason };
  const used = new Intl.ListFormat("en-GB").format([...new Set(numbers)].map((value) => `${value}%`));
  return { reason: `${reason} The rating uses ${used} of the premium. If ${numbers.length === 1 ? "it is a factor" : "they are factors"}, the price is wrong. Say if this is correct, or change the numbers.`, does: "Use percentages of the premium", blocks: true };
}

const sentenceOf = (text: string) => text.split("\n").map((line) => line.trim().replace(/^[-*•]\s+|^\|\s*|\s*\|$|\.$/g, "")).join("; ");

function rowCounts({ items }: RatingSpec, set: QuestionSet): OpenDecision[] {
  const questions = ratedQuestions(set);
  return items.flatMap(({ id, label, factors, counted = "", source }) => factors.flatMap(({ question }) => {
    const table = questions.get(question)?.rowsOf;
    const ask = table === undefined ? undefined : countAsk(table, counted, source.text, set);
    return ask === undefined ? [] : [{ item: id, label, ...ask }];
  }));
}

// A question that shows only for some answers. When its item does not test the question that shows it, an empty or an old answer selects the
// cell. SchemeServe clears a hidden answer to its default value only (docs/schemeserve-rules.md, reset-if-hidden). A rate runs only for a
// cover that the client wants, so the question that chooses the cover needs no test.
function hiddenQuestions({ items, covers }: RatingSpec, set: QuestionSet): OpenDecision[] {
  const conditions = shownWhen(set);
  const questions = ratedQuestions(set);
  // The question, its table, and its page can each have a condition.
  const holdersOf = (question: string): string[] => {
    const own = questions.get(question)?.table ?? questions.get(question)?.rowsOf ?? question;
    return [question, own, ...set.questionPages.filter((page) => page.questions.some(({ formName }) => formName === own)).flatMap(({ questionPageId }) => questionPageId ?? [])];
  };
  return items.flatMap(({ id, label, target, factors, each, basis }) => {
    const tested = new Set(factors.map(({ question }) => question));
    const cover = target.kind === "cover" ? covers.find(({ name }) => name === target.cover) : undefined;
    const chosen = cover?.selectedBy?.question;
    // The numbers that the rating multiplies: the things of a fixed price, and a sum insured of the policy (empty-number.ts).
    const sum = cover?.sumInsured !== undefined && basis !== "fixed" && questions.get(cover.sumInsured)?.table === undefined ? cover.sumInsured : undefined;
    return [...new Set([...factors.map(({ question }) => question), ...[each, sum].flatMap((one) => one ?? [])])].flatMap((question) => {
      const holders = holdersOf(question);
      const gates = [...new Set(conditions.filter(({ name }) => holders.includes(name)).flatMap(({ anyOf }) => anyOf.flat().map((one) => one.question)))];
      if (gates.length === 0 || gates.some((gate) => tested.has(gate) || gate === chosen)) return [];
      const names = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(gates);
      return [{ item: id, label, reason: `${question} shows only for some answers of ${names}, and ${label} does not test ${names}. A hidden question can be empty or keep an old answer.`, does: "Use the answer as it is" }];
    });
  });
}

// A fixed price with no condition goes on each case. No default is safe for that.
const freeForAll = ({ covers, items }: RatingSpec): OpenDecision[] =>
  covers.flatMap(({ name, sumInsured, selectedBy }) => {
    const isPriced = items.some(({ target, factors, cells }) => target.kind === "cover" && target.cover === name && factors.length === 0 && cells.some(({ state }) => state === "built"));
    return sumInsured !== undefined || selectedBy !== undefined || !isPriced ? [] : [{ item: name, label: name, reason: `No question says that the client wants ${name}, so each case pays for it.`, does: "Price it in each case", blocks: true as const }];
  });

// A loading that depends on each property has no property to work on in a fixed price, or in a premium on a sum of the policy. Without a list
// of covers, a loading changes the covers with a sum insured.
function cannotChange({ covers, items }: RatingSpec, questions: Questions): OpenDecision[] {
  const fixed = new Set(covers.flatMap(({ name, sumInsured }) => (sumInsured === undefined ? [name] : [])));
  const ofPolicy = covers.flatMap(({ name, sumInsured }) => (sumInsured !== undefined && questions.get(sumInsured)?.table === undefined ? [name] : []));
  const listed = new Intl.ListFormat("en-GB");
  return items.flatMap((item) => {
    if (item.basis !== "loading" || !item.factors.some(({ question }) => questions.get(question)?.table !== undefined)) return [];
    const names = (item.covers ?? []).filter((name) => fixed.has(name));
    const sums = ofPolicy.filter((name) => item.covers?.includes(name) ?? item.theftExposedOnly !== true);
    const start = `${item.label} depends on an answer of each property, so it cannot change`;
    return [
      ...(names.length === 0 ? [] : [{ item: item.id, label: item.label, reason: `${start} the fixed price of ${listed.format(names)}.`, does: "Leave the fixed price as it is" }]),
      ...(sums.length === 0 ? [] : [{ item: item.id, label: item.label, reason: `${start} the premium of ${listed.format(sums)}, which is for the policy.`, does: "Leave the premium as it is" }]),
    ];
  });
}

const TOGETHER = "Loadings and discounts that apply together";
// The loadings that can change the same case, in one question. Two groups with no link between them have a list each.
function applyTogether(spec: RatingSpec): OpenDecision[] {
  const groups: RatingItem[][] = [];
  const pairs = QUOTE_TYPE_LIST.flatMap((type) => {
    const { items } = itemsFor(spec, type);
    return items.flatMap((second, index) => items.slice(0, index).flatMap((first) => (clashOf(first, second) === "ask" ? [[first, second]] : [])));
  });
  for (const pair of pairs) {
    const linked = groups.filter((group) => group.some(({ id }) => pair.some((one) => one.id === id)));
    const all = [...new Map([...linked.flat(), ...pair].map((one) => [one.id, one])).values()];
    groups.splice(0, groups.length, ...groups.filter((group) => !linked.includes(group)), all);
  }
  if (groups.length === 0) return [];
  const names = groups.map((group) => new Intl.ListFormat("en-GB").format(spec.items.flatMap(({ id, label }) => (group.some((one) => one.id === id) ? [label] : []))));
  return [{ item: TOGETHER, label: TOGETHER, reason: `Some of these can apply together: ${names.join("; ")}. If two of them never do, leave one of them out.`, does: "Use all of them" }];
}

// The rating of each type of quote has its own items, so the checks run for each one. Most of the items are in the three of them, so each
// message comes one time.
export function checkItems(spec: RatingSpec, set: QuestionSet): ItemCheck {
  const { faults, decisions } = checkTypes(spec, set);
  return { faults, decisions: [...decisions, ...applyTogether(spec), ...leftTexts(spec)] };
}

function checkTypes(spec: RatingSpec, set: QuestionSet): ItemCheck {
  if (spec.items.every(({ appliesTo }) => appliesTo === undefined)) return checkType(spec, set);
  const checks = QUOTE_TYPE_LIST.map((type) => checkType(itemsFor(spec, type), set));
  const once = <One,>(all: One[]) => [...new Map(all.map((one) => [JSON.stringify(one), one])).values()];
  return { faults: once(checks.flatMap(({ faults }) => faults)), decisions: once(checks.flatMap(({ decisions }) => decisions)) };
}

function checkType(spec: RatingSpec, set: QuestionSet): ItemCheck {
  const questions = ratedQuestions(set);
  const checks = spec.items.map((item) => itemCheck(item, spec.covers, tableOf(spec.covers, questions), questions));
  const pairs = spec.items.flatMap((second, index) => spec.items.slice(0, index).flatMap((first) => ({ first, second, clash: clashOf(first, second) })));
  const ids = spec.items.map(({ id }) => id);
  const same = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  return {
    faults: [
      ...coversFaults(spec, questions),
      ...same.map((id): ItemFault => ({ item: id, kind: "same-id", message: `Two rating items have the id ${id}.` })),
      ...pairs.flatMap(({ first, second, clash }): ItemFault[] => (clash === "same" ? [{ item: second.id, kind: "same-target", message: `${first.label} and ${second.label} can change the same case. Keep one of them.` }] : [])),
      ...checks.flatMap(({ faults }) => faults),
    ],
    decisions: [
      ...coverQuestions(spec.covers),
      ...freeForAll(spec),
      ...cannotChange(spec, questions),
      ...checks.flatMap(({ decisions }) => decisions),
      ...hiddenQuestions(spec, set),
      ...rowCounts(spec, set),
    ],
  };
}
