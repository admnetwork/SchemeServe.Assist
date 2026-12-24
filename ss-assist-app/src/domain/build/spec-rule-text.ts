import { headingText } from "./spec-sections";

// The whole rule around the words that a model quoted (slice 11 Task 34). A part of a rule can say the opposite: "refer a
// kennel over 20 dogs" is in "Do not refer a kennel over 20 dogs". So the person always reads:
// - the whole sentence of a paragraph
// - the whole row of a table, with the header of the table
// - the whole item of a list, with the items under it and the items that it is under
// - the line that introduces the table, the list, or the paragraph, and the heading above it.
// When the end of a sentence is not clear, the rule has more text and not less. A long rule stays whole.

type Place = { start: number; end: number };
type Kind = "heading" | "row" | "item" | "text";
type Block = Place & { kind: Kind; indent: number };

// The mark of the text that is between two parts of the rule and is not in it.
const GAP = "[…]";

const HEADING = /^ {0,3}#{1,6}\s|^\s*(\*\*|__)[^*_]+\1\s*$/;
const ITEM = /^\s*(?:[-*+•‣◦▪–]|\d{1,3}(?:\.\d{1,3}){2,}[.)]?|\(?(?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])\s+\S/i;
const PAGE_LINE = /^\s*Page[ \t]+\d+\s*$/;
const RULE_LINE = /^[\s|:-]*-[\s|:-]*$/;

function blocksOf(text: string, titles: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let isAfterBlank = true;
  let at = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const start = at;
    at += raw.length + 1;
    if (line === "") isAfterBlank = true;
    // A page of a PDF can end in the middle of a sentence.
    if (line === "" || PAGE_LINE.test(line)) continue;
    const lead = /^\s*/.exec(line)![0];
    const indent = lead.replace(/\t/g, "    ").length;
    const last = blocks.at(-1);
    const isHeading = HEADING.test(line) || titles.includes(headingText(line));
    const isOpenRow = last?.kind === "row" && !isAfterBlank && text[last.start] === "|" && text[last.end - 1] !== "|";
    const kind: Kind = isHeading ? "heading" : line.includes("|") ? "row" : ITEM.test(line) ? "item" : "text";
    const joins = last !== undefined && (isOpenRow ? kind !== "heading" : kind === "text" && (last.kind === "item" ? !isAfterBlank || indent > last.indent : last.kind === "text" && !isAfterBlank));
    if (joins) last.end = start + line.length;
    else blocks.push({ kind, indent, start: start + lead.length, end: start + line.length });
    isAfterBlank = false;
  }
  return blocks;
}

// A point after one of these is not a clear end: "e.g.", "No. 5", "£1.5m.", "R.", "2.".
const SHORT_FORMS = new Set("approx dept etc excl incl max min misc para ref sec est ext fig inc art nos avg temp prof assoc corp exc".split(" "));
const SENTENCE_END = /[.!]["'”’)\]*_]*(?: |\r?\n)(?=["'“‘([*_]*\p{Lu})/gu;

function isClearEnd(text: string, at: number): boolean {
  if (text[at] === "!") return true;
  const word = /[^\s("'“‘*_]*$/.exec(text.slice(Math.max(at - 12, 0), at))![0];
  return !word.includes(".") && /\p{L}{3}/u.test(word) && /[aeiouy]/i.test(word) && !SHORT_FORMS.has(word.toLowerCase());
}

// The start of each sentence of a paragraph, and its end. A paragraph with columns is one sentence, because the action of a
// rule can be in another column.
function sentenceEdges(words: string): number[] {
  if (/\S(?:\t| {3})/.test(words)) return [0, words.length];
  const ends = [...words.matchAll(SENTENCE_END)].filter(({ index }) => isClearEnd(words, index)).map(({ 0: end, index }) => index + end.length);
  return [0, ...ends, words.length];
}

// The start of the sentence at a place. A colon before the place can introduce it, so that sentence is in the rule too.
function sentenceStart(text: string, block: Block, at: number): number {
  const words = text.slice(block.start, block.end);
  const edges = sentenceEdges(words);
  const startOf = (place: number) => edges.filter((edge) => edge <= place).at(-1) ?? 0;
  const own = startOf(at - block.start);
  const colons = [...words.slice(0, own).matchAll(/:\s/g)];
  return block.start + (colons.length === 0 ? own : startOf(colons[0]!.index));
}

function sentenceEnd(text: string, block: Block, at: number): number {
  return block.start + sentenceEdges(text.slice(block.start, block.end)).find((edge) => edge >= at - block.start)!;
}

// The block that a block is under, or -1.
function parentOf(text: string, titles: readonly string[], blocks: readonly Block[], index: number): number {
  const { kind, indent } = blocks[index]!;
  const endsWith = (at: number, signs: RegExp) => signs.test(text.slice(Math.max(blocks[at]!.end - 3, 0), blocks[at]!.end));
  const COLON = /:\**$/;
  let at = index - 1;
  if (kind === "row") {
    while (at >= 0 && blocks[at]!.kind === "row") at -= 1;
    const isTable = blocks[at + 2]?.kind === "row" && RULE_LINE.test(text.slice(blocks[at + 2]!.start, blocks[at + 2]!.end));
    if (isTable && index > at + 1) return at + 1;
    if (at >= 0 && (blocks[at]!.kind === "text" || endsWith(at, COLON))) return at;
  } else if (kind === "item") {
    // An item that ends with a colon and has no item under it introduces the next items.
    const isIntro = (place: number) => endsWith(place, COLON) && blocks[place + 1]!.indent <= blocks[place]!.indent;
    while (at >= 0 && blocks[at]!.kind === "item" && blocks[at]!.indent >= indent && !isIntro(at)) at -= 1;
    if (at >= 0 && (blocks[at]!.kind === "item" || blocks[at]!.kind === "text")) return at;
  } else if (kind === "text") {
    // Paragraphs with no end sign can be a list with no marks.
    while (at >= 0 && blocks[at]!.kind === "text" && !endsWith(at, COLON) && !endsWith(at, /[.!?]/)) at -= 1;
    if (at >= 0 && blocks[at]!.kind !== "heading" && endsWith(at, COLON)) return at;
  } else return -1;
  while (at >= 0 && blocks[at]!.kind !== "heading") at -= 1;
  // The page shows the title of the section already.
  return at >= 0 && titles.includes(headingText(text.slice(blocks[at]!.start, blocks[at]!.end))) ? -1 : at;
}

// The last block of the rule: with the items under an item, the list or the table after a line that introduces it, and the
// rest of a sentence that goes on in a line that looks like an item.
function lastOf(text: string, blocks: readonly Block[], index: number): number {
  const { kind, indent, end } = blocks[index]!;
  let last = index;
  const next = blocks[index + 1];
  if (kind === "item") while (blocks[last + 1]?.kind === "item" && blocks[last + 1]!.indent > indent) last += 1;
  if (kind !== "text" || next === undefined || (next.kind !== "item" && next.kind !== "row")) return last;
  const isIntro = /:\**$/.test(text.slice(end - 3, end));
  if (isIntro) while (blocks[last + 1]?.kind === next.kind) last += 1;
  else if (!/[.!?]/.test(text.slice(end - 2, end)) && !/\n\s*\n/.test(text.slice(end, next.start))) last += 1;
  return last;
}

// The places where a long section can split: the start of the line of each paragraph, item, and row. A block of more than most
// characters, such as a page of a PDF with no empty line, can also split at the start of each line. A heading stays with
// the text after it, and the header of a table with its first rows.
export function cutsIn(text: string, title: string, most: number): number[] {
  const blocks = blocksOf(text, [title]);
  return blocks.flatMap((block, index) => {
    const before = blocks[index - 1];
    const lineStart = text.lastIndexOf("\n", block.start - 1) + 1;
    const isHeld = before === undefined || before.kind === "heading" || RULE_LINE.test(text.slice(block.start, block.end)) || RULE_LINE.test(text.slice(before.start, before.end));
    const lines = block.end - block.start <= most ? [] : [...text.slice(block.start, block.end).matchAll(/\n/g)].map(({ index: at }) => block.start + at + 1);
    return [...(isHeld ? [] : [lineStart]), ...lines];
  });
}

// The text that a piece of a section needs before it, when the piece starts at a place of cutsIn: the lines that introduce it,
// the items that it is under, and the header of its table.
export function leadAt(text: string, title: string, at: number): string {
  const blocks = blocksOf(text, [title]);
  const first = blocks.findIndex(({ end }) => end > at);
  const leads: string[] = [];
  for (let place = first === -1 ? -1 : parentOf(text, [title], blocks, first); place !== -1; place = parentOf(text, [title], blocks, place)) {
    const next = blocks[place + 1]!;
    const line = text.slice(next.start, next.end);
    const isHeader = blocks[place]!.kind === "row" && RULE_LINE.test(line);
    leads.unshift(`${text.slice(blocks[place]!.start, blocks[place]!.end)}\n${isHeader ? `${line}\n` : ""}`);
  }
  return leads.join("");
}

// text has the sections of the words, and titles has their titles. mark is the place of the words in the rule.
export function ruleAround(text: string, titles: readonly string[], { start, end }: Place): { text: string; mark: Place } {
  const blocks = blocksOf(text, titles);
  const first = blocks.findIndex((block) => block.end > start);
  const final = blocks.filter((block) => block.start < end).length - 1;
  if (first === -1 || final < first) return { text: text.slice(start, end), mark: { start: 0, end: end - start } };
  const from = blocks[first]!.kind === "text" ? Math.min(start, sentenceStart(text, blocks[first]!, Math.max(start, blocks[first]!.start))) : Math.min(start, blocks[first]!.start);
  const isWhole = blocks[final]!.kind !== "text";
  const lastEnd = isWhole ? blocks[final]!.end : sentenceEnd(text, blocks[final]!, Math.min(end, blocks[final]!.end));
  const last = lastEnd < blocks[final]!.end ? final : lastOf(text, blocks, final);
  const parts: Place[] = [{ start: from, end: Math.max(end, last === final ? lastEnd : blocks[last]!.end) }];
  for (let at = parentOf(text, titles, blocks, first); at !== -1; at = parentOf(text, titles, blocks, at)) parts.unshift(blocks[at]!);

  let rule = "";
  let shift = 0;
  parts.forEach((part, index) => {
    const between = index === 0 ? [] : text.slice(parts[index - 1]!.end, part.start).split("\n").filter((line) => /[\p{L}\p{N}]/u.test(line) && !PAGE_LINE.test(line));
    rule += `${index === 0 ? "" : "\n"}${between.length === 0 ? "" : `${GAP}\n`}`;
    shift = rule.length - part.start;
    rule += text.slice(part.start, part.end);
  });
  return { text: rule.trimEnd(), mark: { start: start + shift, end: end + shift } };
}
