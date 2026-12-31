import type { OpenDecision } from "./check-items";
import { cellsMeet } from "./item-clash";
import type { Cell, Cover, RatingItem } from "./items";
import type { RatedQuestion } from "./questions";
import { isFree } from "./price-words";
import { numbersIn } from "./source-numbers";
import { saysNoCharge } from "./slices";
import { canRefer, directionOf, hasAmountThatRefers, hasWords, isCommission, refersBeside, rowCells, wordsOf } from "./source-words";

// The cells of a rating item against the row or the sentence that gives them (slice 12 Task 19). A model can give a right number for the
// wrong answer, and each number is then in the text. A row says more than its number: its first cell names an answer or a band.
//
// A fault goes to the model. A question goes to the person, because the words of a text can be right in a way that code does not know.

// These options can be a part of a row that means another thing: "Each other kind", "No claims".
const COMMON = new Set(["yes", "no", "other", "none", "any", "not applicable", "n a"]);
const isRate = ({ basis }: RatingItem) => basis === "per-1000" || basis === "percent" || basis === "fixed";
const sameWords = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join(" ") === [...b].sort().join(" ");
const listed = (names: readonly string[]) => names.join(", ");

// The options that the first cell of a row names. isExact: the cell is the name of one option, in any order of its words.
function namedOptions(row: string | undefined, options: readonly string[]): { names: string[]; isExact: boolean } {
  const words = wordsOf(row ?? "");
  const exact = options.filter((option) => words.length > 0 && sameWords(wordsOf(option), words));
  if (exact.length > 0) return { names: exact, isExact: true };
  const inside = options.filter((option) => /[a-z]{2}/i.test(option) && !COMMON.has(wordsOf(option).join(" ")) && hasWords(words, wordsOf(option)));
  return { names: inside.filter((one) => !inside.some((other) => other !== one && hasWords(wordsOf(other), wordsOf(one)))), isExact: false };
}

const coverName = ({ target }: RatingItem) => (target.kind === "cover" ? target.cover : "");
const textOf = (cell: Cell, item: RatingItem) => cell.source ?? item.source.text;

type Found = { faults: string[]; asked: { label: string; reason: string; does?: string; blocks?: true }[] };

const zeroText = ({ label }: Cell) => `The number for ${label} is 0. Say if this is correct.`;

// The words beside the number of a cell.
function numberWords(item: RatingItem, cell: Extract<Cell, { state: "built" }>): Found {
  const value = Number(cell.value);
  const text = textOf(cell, item);
  const found: Found = { faults: [], asked: [] };
  const ask = (reason: string) => void found.asked.push({ label: cell.label, reason });
  if (value === 0 && !(item.bands?.used === "slices" && saysNoCharge(text)) && !(item.basis === "fixed" && isFree(text, coverName(item)))) found.asked.push({ label: cell.label, reason: zeroText(cell), blocks: true });
  if (!numbersIn(text).has(value)) return found;
  if (item.basis === "loading") {
    if (isCommission(text)) return { faults: [`The text gives ${cell.value} as a commission, and the basis of the item is loading.`], asked: [] };
    const direction = directionOf(value, text, [...(item.source.header ?? []), item.source.section]);
    if (item.share !== undefined) return found;
    if (direction === undefined || direction === "unclear") found.asked.push({ label: cell.label, reason: `The text does not say if ${cell.value} for ${cell.label} makes the premium higher or lower.`, ...(direction === "unclear" ? { blocks: true as const } : {}) });
    else if ((direction === "discount") !== (cell.discount === true)) found.faults.push(`The text gives ${cell.value} as a ${direction}, and the cell ${cell.label} ${cell.discount === true ? "is a discount" : "does not"}.`);
  }
  // The text of a whole item cannot say which of its numbers refers.
  const isElsewhere = cell.source === undefined || item.cells.some((other) => other !== cell && other.source === cell.source && other.state === "refer");
  if (cell.alsoRefers !== true && !isElsewhere && refersBeside(value, text)) found.faults.push(`The text beside ${cell.value} refers the case, and the cell ${cell.label} does not.`);
  if (cell.alsoRefers === true && !canRefer(`${text}\n${(item.source.header ?? []).join("\n")}`)) ask(`The text of ${cell.label} does not say that an underwriter looks at the case.`);
  return found;
}

// The factor that the first cells of the rows name. Two questions can both have the option "Other", and a row names one of them. So code
// takes the factor that agrees with the most rows.
function rowFactor(item: RatingItem, asked: readonly RatedQuestion[]): number {
  const scores = asked.map(({ answers }, index) =>
    item.cells.reduce((sum, { source, when }) => {
      const match = when[index]!;
      const { names } = namedOptions(rowCells(source ?? "")[0], answers);
      if (match.kind !== "answers" || names.length === 0) return sum;
      return sum + (names.some((name) => match.answers.includes(name)) ? 1000 : 1);
    }, 0),
  );
  const best = Math.max(0, ...scores);
  return best === 0 ? -1 : scores.indexOf(best);
}

// The answers of a cell against the first cell of its row.
function rowAnswers(item: RatingItem, cell: Cell, asked: readonly RatedQuestion[], factor: number): Found {
  const found: Found = { faults: [], asked: [] };
  const row = rowCells(cell.source ?? "")[0];
  if (row === undefined) return found;
  const ask = (reason: string) => void found.asked.push({ label: cell.label, reason });
  const others = [...new Set(item.cells.flatMap(({ source }) => rowCells(source ?? "")[0] ?? []))].filter((other) => other !== row);
  cell.when.forEach((match, index) => {
    if (match.kind !== "answers" || index !== factor) return;
    const { names, isExact } = namedOptions(row, asked[index]!.answers);
    if (names.length > 0 && !names.some((name) => match.answers.includes(name))) {
      const text = `The row of the cell ${cell.label} names ${listed(names)}, and the cell does not select it.`;
      if (isExact) found.faults.push(text);
      else ask(text);
      return;
    }
    const isOfOther = (answer: string) => others.some((other) => sameWords(wordsOf(other), wordsOf(answer)));
    const extra = match.answers.filter((answer) => !names.includes(answer) && (names.length > 0 || isOfOther(answer)));
    if (extra.length > 0) ask(names.length > 0 ? `The row of the cell ${cell.label} names ${listed(names)}, and the cell also selects ${listed(extra)}.` : `The cell ${cell.label} selects ${listed(extra)}, and another row has this name.`);
  });
  const selects = (answer: string) => cell.when.some((match) => match.kind === "answers" && match.answers.includes(answer));
  if (/^(?:no|not|without)\b/i.test(row) && selects("Yes") && !cell.when.some((match) => (match.kind === "answers" && match.answers.join() === "No") || (match.kind === "range" && Number(match.to) === 0))) ask(`The row of the cell ${cell.label} starts with "${row.split(/\s/)[0]}", and the cell selects Yes.`);
  return found;
}

const PAIR = /(?:\bbetween\s+(?:GBP|[£€$])?\s*([\d,]*\d(?:\.\d+)?)\s*%?\s+and|([\d,]*\d(?:\.\d+)?)\s*%?\s*(?:\bto\b|-|–))\s*(?:GBP|[£€$])?\s*([\d,]*\d(?:\.\d+)?)/i;

// "31 to 90 days" is one band, so one cell of the row must have the two numbers. An end can be one step away.
function lostBand(item: RatingItem, cell: Cell): string | undefined {
  if (cell.source === undefined || !item.factors.some(({ kind }) => kind === "range")) return undefined;
  const pair = PAIR.exec(rowCells(cell.source)[0] ?? cell.source);
  if (pair === null) return undefined;
  const [from, to] = [pair[1] ?? pair[2], pair[3]].map((text) => Number((text ?? "").replaceAll(",", ""))) as [number, number];
  const near = (text: string | undefined, value: number) => text !== undefined && Math.abs(Number(text) - value) <= 1 && (Number(text) === value || !numbersIn(cell.source!).has(Number(text)));
  const has = item.cells.some(({ source, state, when }) => source === cell.source && (state === "built" || state === "refer") && when.some((match) => match.kind === "range" && near(match.from, from) && near(match.to, to)));
  return has ? undefined : `The text of ${cell.label} gives ${from} to ${to}, and no cell of it has the two numbers.`;
}

export function rowChecks(item: RatingItem, questions: readonly RatedQuestion[]): Found {
  const found: Found = { faults: [], asked: [] };
  const add = (one: Found) => void (found.faults.push(...one.faults), found.asked.push(...one.asked));
  const seen = new Set<string>();
  const factor = rowFactor(item, questions);
  for (const cell of item.cells) {
    // No row gives a cell with noRate or toCome, so its text is about other answers.
    if ((cell.state !== "built" && cell.state !== "refer") || cell.noRate !== undefined || cell.toCome || cell.plus !== undefined) continue;
    if (cell.edited) {
      if (cell.state === "built" && Number(cell.value) === 0) found.asked.push({ label: cell.label, reason: zeroText(cell), blocks: true });
      continue;
    }
    add(rowAnswers(item, cell, questions, factor));
    const band = cell.source === undefined || seen.has(cell.source) ? undefined : lostBand(item, cell);
    if (cell.source !== undefined) seen.add(cell.source);
    if (band !== undefined) found.asked.push({ label: cell.label, reason: band });
    if (cell.state === "built") add(numberWords(item, cell));
    else if (cell.source !== undefined && hasAmountThatRefers(cell.source) && !item.cells.some(({ source, state }) => source === cell.source && state === "built")) found.asked.push({ label: cell.label, reason: `The text of ${cell.label} gives a number and refers, and the cell has no number.`, does: "Refer the case" });
  }
  if (isRate(item) && item.choice === undefined) {
    for (const rate of item.cells.filter(({ state }) => state === "built")) for (const other of item.cells) if (other.state === "refer" && cellsMeet(rate, other)) found.asked.push({ label: rate.label, reason: `${rate.label} gives a rate and ${other.label} refers for the same answers. Say which one applies.` });
  }
  if (item.basis === "loading" && item.covers === undefined && item.coverWords !== undefined) found.asked.push({ label: item.label, reason: `The text says "${item.coverWords}". Say which covers ${item.label} changes.`, does: "Use the default covers" });
  return found;
}

// The questions about the covers together. A wrong question gives a wrong sum insured or a free cover, and both calculations agree.
export function coverQuestions(covers: readonly Cover[]): OpenDecision[] {
  const decision = (cover: Cover, reason: string, does: string): OpenDecision => ({ item: cover.name, label: cover.name, reason, does });
  const choice = ({ selectedBy }: Cover) => selectedBy && `${selectedBy.question}\n${selectedBy.answer}`;
  const names = ({ name }: Cover, question: string) => question.toLowerCase().includes(wordsOf(name).join(""));
  return covers.flatMap((cover, index) => {
    const before = covers.slice(0, index);
    const others = covers.filter((other) => other !== cover);
    const sum = cover.sumInsured === undefined ? undefined : before.find(({ sumInsured }) => sumInsured === cover.sumInsured);
    const same = before.find((other) => cover.selectedBy !== undefined && choice(other) === choice(cover) && (cover.partOf === undefined || other.partOf !== cover.partOf));
    const used = [...(cover.sumInsured === undefined ? [] : [cover.sumInsured]), ...(cover.selectedBy === undefined ? [] : [cover.selectedBy.question])];
    return [
      ...(cover.asks ?? []).map(({ reason, does }) => ({ ...decision(cover, reason, does), blocks: true as const })),
      ...(sum === undefined ? [] : [decision(cover, `${sum.name} and ${cover.name} have the same sum insured, ${cover.sumInsured}. Say if this is correct.`, "Use one sum insured for both")]),
      ...(same === undefined ? [] : [decision(cover, `${same.name} and ${cover.name} have the same choice, ${cover.selectedBy!.question}. Say if this is correct.`, "Use one choice for both")]),
      ...used.flatMap((question) => {
        const owner = names(cover, question) ? undefined : others.find((other) => names(other, question));
        return owner === undefined ? [] : [decision(cover, `${question} looks like a question of ${owner.name}, and ${cover.name} uses it.`, "Use this question")];
      }),
      ...(cover.selectedBy === undefined && cover.sumInsured !== undefined && others.some(({ selectedBy }) => selectedBy !== undefined) ? [decision(cover, `No question says that the client wants ${cover.name}, so each case pays for it.`, "Price it in each case")] : []),
      ...(cover.selectedBy !== undefined && /^no$/i.test(cover.selectedBy.answer) ? [decision(cover, `The answer No of ${cover.selectedBy.question} selects ${cover.name}.`, "Use the answer No")] : []),
    ];
  });
}
