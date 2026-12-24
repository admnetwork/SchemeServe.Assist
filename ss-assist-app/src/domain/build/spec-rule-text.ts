import { headingText } from "./spec-sections";

// The whole rule around the words that a model quoted (slice 11 Task 34). A part of a rule can say the opposite: "refer a
// kennel over 20 dogs" is in "Do not refer a kennel over 20 dogs". So the person always reads:
// - the whole sentence of a paragraph
// - the whole row of a table, with the header of the table
// - the whole item of a list, with the items under it and the items that it is under
// - the line that introduces the table, the list, or the paragraph, and each heading above it in the section
// - each short line above it that can be a heading, because a specification can have headings with no mark
// - the next sentence, when it can limit the rule, such as "This does not apply to a new van."
// The titles above the section are in spec-section-paths.ts. Code does not judge if a line changes the rule: it shows the line.
// When the end of a sentence is not clear, the rule has more text and not less. A long rule stays whole.

type Place = { start: number; end: number };
type Kind = "heading" | "row" | "item" | "text";
export type Block = Place & { kind: Kind; indent: number };

// The mark of the text that is between two parts of the rule and is not in it.
const GAP = "[…]";

const HEADING = /^ {0,3}#{1,6}\s|^\s*(\*\*|__)[^*_]+\1\s*$/;
const ITEM = /^\s*(?:[-*+•‣◦▪–]|\d{1,3}(?:\.\d{1,3}){2,}[.)]?|\(?(?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])\s+\S/i;
const PAGE_LINE = /^\s*Page[ \t]+\d+\s*$/;
const RULE_LINE = /^[\s|:-]*-[\s|:-]*$/;

export function blocksOf(text: string, titles: readonly string[]): Block[] {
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
    // An empty line can be in the middle of a sentence.
    const goesOn = kind === "text" && /^\s*\p{Ll}/u.test(line) && last !== undefined && !/[.!?:;]["'”’)\]*_]*$/.test(text.slice(Math.max(last.end - 4, last.start), last.end));
    const joins = last !== undefined && (isOpenRow ? kind !== "heading" : kind === "text" && (last.kind === "item" ? !isAfterBlank || indent > last.indent || goesOn : last.kind === "text" && (!isAfterBlank || goesOn)));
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
  const from = colons.length === 0 ? own : startOf(colons[0]!.index);
  return block.start + edges.filter((edge) => edge <= from).reduceRight((place, edge) => (edge < place && LIMITS.test(words.slice(place)) ? edge : place), from);
}

// The start of the last sentence of a paragraph.
export const lastSentence = (text: string, block: Block): number => sentenceStart(text, block, block.end - 1);

function sentenceEnd(text: string, block: Block, at: number): number {
  return block.start + sentenceEdges(text.slice(block.start, block.end)).find((edge) => edge >= at - block.start)!;
}

const COLON = /:\**$/;
const endsWith = (text: string, { start, end }: Place, signs: RegExp) => signs.test(text.slice(Math.max(end - 3, start), end));

const MAX_TITLE_CHARS = 100;

// The lines of a paragraph that can be a heading with no mark: short, with no end sign, and before a line that starts a
// sentence of its own.
function titleLines(text: string, block: Block): Place[] {
  if (block.kind !== "text") return [];
  const lines: Place[] = [];
  let at = block.start;
  for (const line of text.slice(block.start, block.end).split("\n")) {
    lines.push({ start: at, end: at + line.trimEnd().length });
    at += line.length + 1;
  }
  const isLow = ({ start, end }: Place) => /^\s*\p{Ll}/u.test(text.slice(start, end));
  return lines.filter((line, index) => {
    const length = line.end - line.start;
    return length > 0 && length <= MAX_TITLE_CHARS && !endsWith(text, line, /[.!?;,]["'”’)\]*_]*$/) && !isLow(line) && (lines[index + 1] === undefined || !isLow(lines[index + 1]!));
  });
}

const levelOf = (text: string, { start, end }: Place) => /^#{1,6}(?=\s)/.exec(text.slice(start, end))?.[0].length ?? 7;

// The block that a block is under, or null. lines has the lines of a paragraph that can be a heading, when the rest of the
// paragraph does not introduce the block.
function parentOf(text: string, titles: readonly string[], blocks: readonly Block[], index: number): { at: number; lines?: Place[] } | null {
  const block = blocks[index]!;
  const { kind, indent } = block;
  const hasColon = (at: number) => endsWith(text, blocks[at]!, COLON);
  let at = index - 1;
  if (kind === "row") {
    while (at >= 0 && blocks[at]!.kind === "row") at -= 1;
    const isTable = blocks[at + 2]?.kind === "row" && RULE_LINE.test(text.slice(blocks[at + 2]!.start, blocks[at + 2]!.end));
    if (isTable && index > at + 1) return { at: at + 1 };
    if (at >= 0 && (blocks[at]!.kind === "text" || hasColon(at))) return { at };
  } else if (kind === "item") {
    // An item that ends with a colon and has no item under it introduces the next items.
    const isIntro = (place: number) => hasColon(place) && blocks[place + 1]!.indent <= blocks[place]!.indent;
    while (at >= 0 && blocks[at]!.kind === "item" && blocks[at]!.indent >= indent && !isIntro(at)) at -= 1;
    if (at >= 0 && (blocks[at]!.kind === "item" || blocks[at]!.kind === "text")) return { at };
  } else if (kind === "text" && at >= 0 && blocks[at]!.kind !== "heading" && hasColon(at)) return { at };
  // The nearest heading, or a line that can be one. After a list or a table, a line with a colon can still introduce a
  // paragraph with no end sign.
  const level = kind === "heading" ? levelOf(text, block) : 8;
  const isSentence = kind === "text" && endsWith(text, block, /[.!?]["'”’)\]*_]*$/);
  let isAfterList = false;
  for (; at >= 0; at -= 1) {
    const other = blocks[at]!;
    if (other.kind === "heading") {
      // The page shows the title of the section already.
      if (titles.includes(headingText(text.slice(other.start, other.end)))) return null;
      if (levelOf(text, other) < level || (level === 7 && at === index - 1)) return { at };
    } else if (other.kind !== "text") isAfterList = true;
    else if (kind !== "heading") {
      if (hasColon(at) && !(isAfterList && isSentence)) return { at };
      const lines = titleLines(text, other).filter((line) => !endsWith(text, line, COLON) || !isAfterList);
      if (lines.length > 0) return { at, lines };
    } else if (at === index - 1 && at > 0 && blocks[at - 1]!.kind !== "heading") {
      // A line of its own directly above a heading.
      const line = titleLines(text, other).at(-1);
      if (line?.end === other.end) return { at, lines: [line] };
    }
  }
  return null;
}

// The rows above a row that say what its empty first cells mean: the nearest filled cell, and a row with only a first cell,
// which is a title of the rows under it.
function groupRows(text: string, blocks: readonly Block[], index: number): Place[] {
  let top = index;
  while (blocks[top - 1]?.kind === "row") top -= 1;
  const isLed = text[blocks[top]!.start] === "|";
  const cellsOf = ({ start, end }: Block) => {
    const signs = [...text.slice(start, end).matchAll(/(?<!\\)\|/g)].map(({ index: at }) => start + at + 1);
    const starts = isLed ? signs : [start, ...signs];
    const cells = starts.map((from, place) => ({ end: starts[place + 1] ?? end, isFilled: /[\p{L}\p{N}]/u.test(text.slice(from, starts[place + 1] ?? end)) }));
    return starts.at(-1) === end ? cells.slice(0, -1) : cells;
  };
  const firstOf = (cells: ReturnType<typeof cellsOf>) => cells.findIndex(({ isFilled }) => isFilled);
  const isTitle = (cells: ReturnType<typeof cellsOf>) => cells.length > 1 && firstOf(cells) === 0 && cells.filter(({ isFilled }) => isFilled).length === 1;
  const own = cellsOf(blocks[index]!);
  let empty = Math.max(firstOf(own), 0);
  let hasTitle = isTitle(own);
  const hasHeader = blocks[top + 1]?.kind === "row" && RULE_LINE.test(text.slice(blocks[top + 1]!.start, blocks[top + 1]!.end));
  const rows: Place[] = [];
  for (let at = index - 1; at >= top + (hasHeader ? 2 : 0) && (empty > 0 || !hasTitle); at -= 1) {
    const row = blocks[at]!;
    const cells = cellsOf(row);
    const first = firstOf(cells);
    if (first === -1) continue;
    const isGroup = !hasTitle && isTitle(cells);
    if (first >= empty && !isGroup) continue;
    rows.unshift({ start: row.start, end: isGroup ? row.end : cells[empty - 1]!.end });
    hasTitle ||= isGroup;
    empty = Math.min(empty, first);
  }
  return rows;
}

// A document with no headings and no end signs has only lines that can be a heading. The rule then has the first one and the
// nearest ones, and the mark GAP shows that there are more.
const MAX_TITLE_LINES = 20;

const withFewLines = (lines: readonly Place[]) => (lines.length <= MAX_TITLE_LINES ? lines : [lines[0]!, ...lines.slice(1 - MAX_TITLE_LINES)]);

// Each part of the section above a block that the rule needs, in order.
export function leadsOf(text: string, titles: readonly string[], blocks: readonly Block[], index: number, ownLines: readonly Place[] = []): Place[] {
  const wholes: Place[] = [];
  const lines: Place[] = [...ownLines].reverse();
  let at = index;
  for (;;) {
    if (blocks[at]!.kind === "row") wholes.push(...groupRows(text, blocks, at));
    const parent = parentOf(text, titles, blocks, at);
    if (parent === null) break;
    at = parent.at;
    if (parent.lines === undefined) wholes.push(blocks[at]!);
    else lines.push(...[...parent.lines].reverse());
  }
  return [...wholes, ...withFewLines(lines.reverse())].sort((a, b) => a.start - b.start);
}

// True when the last block of a text can introduce the text after it: a colon, a heading, or a line that can be a heading. A
// section with only one line under its title does not, because that line is its content.
export function introducesNext(text: string, blocks: readonly Block[]): boolean {
  const last = blocks.at(-1);
  if (last === undefined) return false;
  if (last.kind === "heading") return blocks.length > 1;
  if (endsWith(text, last, COLON)) return true;
  const before = blocks.at(-2);
  return before !== undefined && before.kind !== "heading" && titleLines(text, last).at(-1)?.end === last.end;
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
  if (first === -1) return "";
  const leads = leadsOf(text, [title], blocks, first).map(({ start, end }) => {
    const next = blocks.find((block) => block.start > start);
    const line = next === undefined ? "" : text.slice(next.start, next.end);
    return `${text.slice(start, end)}\n${next?.kind === "row" && RULE_LINE.test(line) ? `${line}\n` : ""}`;
  });
  return leads.join("");
}

// The first words of a sentence that can limit the rule before it.
const LIMITS = /^[^\p{L}]*(?:this|these|those|that|it|they|such|except|exceptions?|excluding|unless|however|but|only|provided|otherwise|nor|nothing|other than|apart from|the above)\b/iu;

// The sentences after a rule that can limit it. at is the end of the rule, in or at the end of the block with the index last.
function limitsAfter(text: string, blocks: readonly Block[], last: number, at: number): Place[] {
  const found: Place[] = [];
  // Reads the sentences of a block from a place. It gives the end of the last one that can limit the rule.
  const read = (block: Block, from: number) => {
    let end = from;
    for (const edge of sentenceEdges(text.slice(block.start, block.end)).map((place) => block.start + place)) {
      if (edge <= end) continue;
      if (!LIMITS.test(text.slice(end, edge))) break;
      end = edge;
    }
    return end;
  };
  const rule = blocks[last]!;
  if (at < rule.end) {
    const end = rule.kind === "text" ? read(rule, at) : at;
    if (end > at) found.push({ start: at, end });
    if (end < rule.end) return found;
  }
  // The other rows, items, or lines of the same list can be before the sentence.
  const isLine = ({ kind, end, start }: Block) => kind === "text" && !endsWith(text, { start, end }, /[.!?]["'”’)\]*_]*$/);
  for (let index = last + 1; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (block.kind === "heading") break;
    if (block.kind !== "row" && LIMITS.test(text.slice(block.start, block.end))) {
      const end = block.kind === "text" ? read(block, block.start) : block.end;
      const final = end < block.end ? index : lastOf(text, blocks, index);
      found.push({ start: block.start, end: final === index ? end : blocks[final]!.end });
      if (end < block.end) break;
      index = final;
    } else if (found.length > 0 || !(block.kind === "text" ? isLine(rule) && isLine(block) : block.kind === rule.kind)) break;
  }
  return found;
}

// text has the sections of the words, and titles has their titles. The rule can start in the middle of a sentence that limits
// another one, so it also has the sentence before such a sentence. mark is the place of the words in the rule.
export function ruleAround(text: string, titles: readonly string[], { start, end }: Place): { text: string; mark: Place } {
  const blocks = blocksOf(text, titles);
  const first = blocks.findIndex((block) => block.end > start);
  const final = blocks.filter((block) => block.start < end).length - 1;
  if (first === -1 || final < first) return { text: text.slice(start, end), mark: { start: 0, end: end - start } };
  const from = blocks[first]!.kind === "text" ? Math.min(start, sentenceStart(text, blocks[first]!, Math.max(start, blocks[first]!.start))) : Math.min(start, blocks[first]!.start);
  const isWhole = blocks[final]!.kind !== "text";
  const lastEnd = isWhole ? blocks[final]!.end : sentenceEnd(text, blocks[final]!, Math.min(end, blocks[final]!.end));
  const last = lastEnd < blocks[final]!.end ? final : lastOf(text, blocks, final);
  const own = { start: from, end: Math.max(end, last === final ? lastEnd : blocks[last]!.end) };
  const limits = limitsAfter(text, blocks, last, own.end);
  // The next sentence of the same paragraph stays on the line of the rule.
  if (limits[0]?.start === own.end) own.end = limits.shift()!.end;
  const ownLines = titleLines(text, blocks[first]!).filter((line) => line.end <= from);
  const parts: Place[] = [...leadsOf(text, titles, blocks, first, ownLines), own, ...limits];

  let rule = "";
  let shift = 0;
  parts.forEach((part, index) => {
    const between = index === 0 ? [] : text.slice(parts[index - 1]!.end, part.start).split("\n").filter((line) => /[\p{L}\p{N}]/u.test(line) && !PAGE_LINE.test(line));
    rule = `${rule.trimEnd()}${index === 0 ? "" : "\n"}${between.length === 0 ? "" : `${GAP}\n`}`;
    if (part === own) shift = rule.length - part.start;
    rule += text.slice(part.start, part.end);
  });
  return { text: rule.trimEnd(), mark: { start: start + shift, end: end + shift } };
}
