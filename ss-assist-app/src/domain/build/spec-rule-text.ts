import { headingText, ownTitle, type SpecSection } from "./spec-sections";

// The text of the specification around the words that a model quoted (slice 11 Task 34). A part of a rule can say the opposite:
// "refer a kennel over 20 dogs" is in "Do not refer a kennel over 20 dogs". Code does not judge if a line changes a rule, and
// it has no list of words for that. It always shows the same places:
// - the whole paragraph, or the whole row or item. A row has the header and the filled cells above it. An item has its
//   parents, the items under it, and its introduction
// - the title of the section and all of a short section. A long one gives its first paragraph, and the one before the quote
// - each title that the section is under, with the text between that title and the next one. A long text gives its first
//   and its last paragraph, and a long paragraph gives its start and its end
// - the end of the section before, when it can be a title: a line with no full stop, or a bold title with its text
// - a line with a colon, or a bold line, that is the last one before a title, because it introduces what is under the title.
// GAP is at each place where text is left out, so the person sees that there is more to read. whole() gives all of it.

type Place = { start: number; end: number };
type Kind = "heading" | "row" | "item" | "text";
type Block = Place & { kind: Kind; indent: number };
export type Marked = { text: string; mark: Place };

export const GAP = "[…]";

const HASHES = /^ {0,3}(#{1,6})\s/;
const BOLD = /^\s*(\*\*|__)[^*_]+\1\s*$/;
const ITEM = /^\s*(?:[-*+•‣◦▪–]|\d{1,3}(?:\.\d{1,3}){2,}[.)]?|\(?(?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])\s+\S/i;
const PAGE_LINE = /^\s*Page[ \t]+\d+\s*$/;
const RULE_LINE = /^(?=[^-]*-)[\s|:-]*$/;
const COLON = /:\**$/;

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
    const isHeading = HASHES.test(line) || BOLD.test(line) || titles.includes(headingText(line));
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

const sliceOf = (text: string, { start, end }: Place) => text.slice(start, end);
const endsWithColon = (text: string, { start, end }: Place) => COLON.test(text.slice(Math.max(end - 3, start), end));
const isRuleLine = (text: string, block: Block | undefined) => block?.kind === "row" && RULE_LINE.test(sliceOf(text, block));

const isLedTable = (text: string, top: Place) => text[top.start] === "|";

// The cells of a row. The end of a cell is after its "|". isLed is true for a table whose rows start with "|".
function cellsIn(text: string, { start, end }: Place, isLed: boolean): (Place & { isFilled: boolean })[] {
  const signs = [...text.slice(start, end).matchAll(/(?<!\\)\|/g)].map(({ index: at }) => start + at + 1);
  const starts = isLed ? signs : [start, ...signs];
  const cells = starts.map((from, place) => ({ start: from, end: starts[place + 1] ?? end, isFilled: /[\p{L}\p{N}]/u.test(text.slice(from, starts[place + 1] ?? end)) }));
  return starts.at(-1) === end ? cells.slice(0, -1) : cells;
}

// True for a row that starts a new table under another table: it is after an empty line, and a line such as "| --- |" is under
// it. With no empty line it is a row of the same table, because some tables have a line under each row. For the same reason, a
// row after such a line never starts a new table.
function isNextTable(text: string, blocks: readonly Block[], index: number): boolean {
  const block = blocks[index]!;
  const before = blocks[index - 1];
  return before?.kind === "row" && block.kind === "row" && /\n\s*\n/.test(text.slice(before.end, block.start)) && !isRuleLine(text, before) && !isRuleLine(text, block) && isRuleLine(text, blocks[index + 1]);
}

// The blocks of a section for the units of slice 18. A title is the title of the section or a line with "#". A bold line is a
// text here. A header and a line are the first two rows of a table with a line such as "| --- |". cells is empty for a block that is
// not a row, and header is empty for a row of a table with no such line.
export type SpecBlock = Place & { kind: "title" | "header" | "line" | "row" | "item" | "text"; cells: string[]; header: string[] };

export function specBlocks(text: string, title: string): SpecBlock[] {
  const blocks = blocksOf(text, [title]);
  let top = 0;
  return blocks.map((block, index) => {
    const { start, end, kind } = block;
    const line = sliceOf(text, block);
    const plain = { start, end, cells: [], header: [] };
    if (kind === "heading") return { ...plain, kind: HASHES.test(line) || headingText(line) === title ? "title" : "text" };
    if (kind !== "row") return { ...plain, kind };
    if (blocks[index - 1]?.kind !== "row" || isNextTable(text, blocks, index)) top = index;
    const wordsOf = (row: Block) => cellsIn(text, row, isLedTable(text, blocks[top]!)).map((cell) => sliceOf(text, cell).replace(/(?<!\\)\|$/, "").replace(/\s+/g, " ").trim());
    if (isRuleLine(text, block)) return { ...plain, kind: "line" };
    const hasHeader = isRuleLine(text, blocks[top + 1]);
    return { start, end, kind: hasHeader && index === top ? "header" : "row", cells: wordsOf(block), header: hasHeader && index > top ? wordsOf(blocks[top]!) : [] };
  });
}

// The place of the first row of the table that a row is in.
function topOf(text: string, blocks: readonly Block[], index: number): number {
  let top = index;
  while (blocks[top - 1]?.kind === "row" && !isNextTable(text, blocks, top)) top -= 1;
  return top;
}

const isTitleRow = (cells: ReturnType<typeof cellsIn>) => cells.length > 1 && cells[0]!.isFilled && cells.filter(({ isFilled }) => isFilled).length === 1;

// The rows above a row that say what its empty first cells mean: the nearest filled cell, and a row with only a first cell,
// which is a title of the rows under it.
function groupRows(text: string, blocks: readonly Block[], index: number, top: number): Place[] {
  const isLed = isLedTable(text, blocks[top]!);
  const cellsOf = (row: Block) => cellsIn(text, row, isLed);
  const firstOf = (cells: ReturnType<typeof cellsOf>) => cells.findIndex(({ isFilled }) => isFilled);
  const own = cellsOf(blocks[index]!);
  let empty = Math.max(firstOf(own), 0);
  let hasTitle = isTitleRow(own);
  const rows: Place[] = [];
  for (let at = index - 1; at >= top + (isRuleLine(text, blocks[top + 1]) ? 2 : 0) && (empty > 0 || !hasTitle); at -= 1) {
    // The same header again is not a cell that a row repeats.
    if (isNextTable(text, blocks, at)) continue;
    const row = blocks[at]!;
    const cells = cellsOf(row);
    const first = firstOf(cells);
    if (first === -1) continue;
    const isGroup = !hasTitle && isTitleRow(cells);
    if (first >= empty && !isGroup) continue;
    rows.unshift({ start: row.start, end: isGroup ? row.end : cells[empty - 1]!.end });
    hasTitle ||= isGroup;
    empty = Math.min(empty, first);
  }
  return rows;
}

// The rows and the items that a block needs above it, and the line that introduces its table or its list.
function leadsOf(text: string, blocks: readonly Block[], index: number): Place[] {
  const { kind, indent } = blocks[index]!;
  let at = index - 1;
  if (kind === "row") {
    let top = topOf(text, blocks, index);
    // A table with the same header words as the one above goes on from it.
    const wordsOf = (row: Block) => sliceOf(text, row).replace(/\s+/g, " ").replace(/ ?\| ?/g, "|");
    while (blocks[top - 1]?.kind === "row") {
      const above = topOf(text, blocks, top - 1);
      if (wordsOf(blocks[above]!) !== wordsOf(blocks[top]!)) break;
      top = above;
    }
    // Rows with only a first cell directly above the table can be its title, such as "Do not refer". A group of such rows starts
    // after an empty line or at the first row. In any other group they can be ordinary rows of the table above, so only the
    // nearest one shows.
    const isTitleAt = (place: number) => blocks[place]?.kind === "row" && isTitleRow(cellsIn(text, blocks[place]!, isLedTable(text, blocks[place]!)));
    const isGroupStart = (place: number) => blocks[place - 1]?.kind !== "row" || /\n\s*\n/.test(text.slice(blocks[place - 1]!.end, blocks[place]!.start));
    let title = isTitleAt(top - 1) ? top - 1 : top;
    for (let place = top - 1; isTitleAt(place); place -= 1) if (isGroupStart(place)) title = place;
    // The line that introduces the first of two tables can be about both, so the second one shows it too.
    while (blocks[at]?.kind === "row") at -= 1;
    const header = isRuleLine(text, blocks[top + 1]) && index > top ? [blocks[top]!] : [];
    const intro = blocks[at];
    const isIntro = intro !== undefined && (intro.kind === "text" || endsWithColon(text, intro));
    return [...(isIntro ? [...leadsOf(text, blocks, at), intro] : []), ...blocks.slice(title, top), ...header, ...groupRows(text, blocks, index, top)];
  }
  // An item that ends with a colon and has no item under it introduces the next items.
  const isIntro = (place: number) => endsWithColon(text, blocks[place]!) && blocks[place + 1]!.indent <= blocks[place]!.indent;
  if (kind === "item") while (blocks[at]?.kind === "item" && blocks[at]!.indent >= indent && !isIntro(at)) at -= 1;
  const parent = blocks[at];
  const isParent = parent !== undefined && (kind === "item" ? parent.kind === "item" || parent.kind === "text" : kind === "text" && parent.kind !== "heading" && endsWithColon(text, parent));
  return isParent ? [...leadsOf(text, blocks, at), parent] : [];
}

// The last block of the text: with the items under an item, the list or the table after a line that introduces it, and the
// rest of a sentence that goes on in a line that looks like an item.
function lastOf(text: string, blocks: readonly Block[], index: number): number {
  const { kind, indent, end } = blocks[index]!;
  let last = index;
  const next = blocks[index + 1];
  if (kind === "item") while (blocks[last + 1]?.kind === "item" && blocks[last + 1]!.indent > indent) last += 1;
  if (kind !== "text" || next === undefined || (next.kind !== "item" && next.kind !== "row")) return last;
  if (endsWithColon(text, blocks[index]!)) while (blocks[last + 1]?.kind === next.kind) last += 1;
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
    const isHeld = before === undefined || before.kind === "heading" || isRuleLine(text, block) || isRuleLine(text, before);
    const lines = block.end - block.start <= most ? [] : [...sliceOf(text, block).matchAll(/\n/g)].map(({ index: at }) => block.start + at + 1);
    return [...(isHeld ? [] : [lineStart]), ...lines];
  });
}

const hasWords = (text: string) => text.split("\n").some((line) => /[\p{L}\p{N}]/u.test(line) && !PAGE_LINE.test(line));

// The places in order, with GAP where text between them is left out. from and to are the limits of the text that the person can
// expect. A place that starts in another one, or at its end, joins it.
function partsOf(text: string, places: readonly Place[], from: number, to: number): (Place | typeof GAP)[] {
  const parts: (Place | typeof GAP)[] = [];
  let last: Place | undefined;
  for (const place of [...places].sort((a, b) => a.start - b.start)) {
    if (last !== undefined && place.start <= last.end) {
      last.end = Math.max(last.end, place.end);
      continue;
    }
    if (hasWords(text.slice(last?.end ?? Math.min(from, place.start), place.start))) parts.push(GAP);
    parts.push((last = { ...place }));
  }
  if (last !== undefined && hasWords(text.slice(last.end, to))) parts.push(GAP);
  return parts;
}

const textsOf = (text: string, parts: ReturnType<typeof partsOf>) => parts.map((part) => (part === GAP ? GAP : sliceOf(text, part).trimEnd()));

// quote is in one of the parts.
function markedText(text: string, parts: ReturnType<typeof partsOf>, quote: Place): Marked {
  const texts = textsOf(text, parts);
  const own = parts.findIndex((part) => part !== GAP && part.start <= quote.start && quote.end <= part.end);
  const shift = texts.slice(0, own).reduce((sum, one) => sum + one.length + 1, 0) - (parts[own] as Place).start;
  return { text: texts.join("\n"), mark: { start: quote.start + shift, end: quote.end + shift } };
}

// A longer text gives only a part of it.
const MAX_ABOVE_CHARS = 600;

const LIST_MARK = /^\s*(?:[-*+•‣◦▪–]|\(?(?:\d{1,3}|[a-z]|[ivx]{1,5})[.)])\s+/i;
const NUMBER = /^(\d{1,3}(?:\.\d{1,3})*)\.?\s/;
// The level of a bold line, and of a title with no "#".
const [BOLD_LEVEL, PLAIN_LEVEL] = [7, 8];

// A title with the text up to the next one. title is null for a text with no title, at the start. number is only for a
// section. depth is the count of the groups of the number, or the level. blocks has the text without the title.
type Node = Place & { section: number; title: Block | null; isSection: boolean; number: string; level: number; depth: number; blocks: Block[] };

function nodesOf(own: SpecSection, section: number, offset: number): Node[] {
  const { text } = own;
  const title = ownTitle(own);
  const nodes: Node[] = [];
  for (const block of blocksOf(text, [title])) {
    const place = { ...block, start: block.start + offset, end: block.end + offset };
    const isTitle = block.kind === "heading";
    if (!isTitle && nodes.length > 0) {
      nodes.at(-1)!.blocks.push(place);
      continue;
    }
    const line = sliceOf(text, block);
    const isSection = isTitle && title !== "" && nodes.length === 0 && headingText(line) === title;
    const level = HASHES.exec(line)?.[1]!.length ?? (isSection ? PLAIN_LEVEL : BOLD_LEVEL);
    const number = isSection ? (NUMBER.exec(title)?.[1] ?? "") : "";
    nodes.push({ start: place.start, end: 0, section, title: isTitle ? place : null, isSection, number, level: isTitle ? level : PLAIN_LEVEL + 1, depth: number === "" ? level : number.split(".").length, blocks: isTitle ? [] : [place] });
  }
  return nodes.map((node, index) => ({ ...node, start: index === 0 ? offset : node.start, end: nodes[index + 1]?.start ?? offset + text.length }));
}

export type SpecOutline = {
  // The text around a quote, and all the text of its section, of what the section is under, and of what is under it.
  around: (quote: Place) => Marked;
  whole: (quote: Place) => Marked;
  // The titles above a section, each with its text, and the lines that introduce the section. Its own title is not here.
  above: (section: number) => string[];
  // The sections that a section is under, the nearest first.
  parents: (section: number) => number[];
  // The text that a piece of a section needs before it, when the piece starts at a place of cutsIn.
  before: (at: number) => string;
  // The last sentence of each text above an item of a list, such as "The scheme is not intended for:". null for another text, and for a
  // list with no text above it.
  lead: (at: number) => string | null;
};

// The places are in the text of all the sections.
export function specOutline(sections: readonly SpecSection[]): SpecOutline {
  const all = sections.map(({ text }) => text).join("");
  let offset = 0;
  const nodes = sections.flatMap((section, index) => nodesOf(section, index, (offset += section.text.length) - section.text.length));
  const nodeAt = (at: number) => Math.max(nodes.filter(({ start }) => start <= at).length - 1, 0);

  const sectionOf = ({ section }: Node) => nodes.find((one) => one.section === section && one.isSection);

  // The nodes that a node is under, and the nodes whose last line introduces it. A title is under another one when its number
  // continues the number of the other ("1.1" in "1."), or when the other has a higher level.
  const ancestors = new Map<number, { parents: Node[]; intros: Node[] }>();
  const aboveNode = (index: number) => {
    const known = ancestors.get(index);
    if (known !== undefined) return known;
    const own = nodes[index]!;
    const { number } = sectionOf(own) ?? own;
    const found: { parents: Node[]; intros: Node[] } = { parents: [], intros: [] };
    const numbers = new Set<string>();
    let level = own.level;
    // The lowest depth of the titles from here to the node. A line before a deeper title does not introduce the node.
    const depthOf = ({ isSection, depth }: Node) => (isSection ? depth : depth + 100);
    let [depth, introDepth] = [depthOf(own), Number.POSITIVE_INFINITY];
    for (let at = index - 1; at >= 0; at -= 1) {
      const node = nodes[at]!;
      const next = depthOf(nodes[at + 1]!);
      depth = Math.min(depth, next);
      const isSame = node.section === own.section;
      const isNumbered = node.number !== "" && number.startsWith(`${node.number}.`) && !numbers.has(node.number);
      if (isNumbered) numbers.add(node.number);
      if (isNumbered || (isSame && node.isSection) || (node.title !== null && node.level < level && (isSame || node.level < BOLD_LEVEL))) {
        found.parents.push(node);
        level = Math.min(level, node.level);
      }
      const last = node.blocks.at(-1);
      const isIntro = last === undefined ? isBold(node) : last.kind !== "row" && endsWithColon(all, last);
      if (isIntro && next === depth && next < introDepth) {
        introDepth = next;
        found.intros.push(node);
      }
    }
    ancestors.set(index, found);
    return found;
  };

  const isBold = ({ title, isSection, level }: Node) => title !== null && !isSection && level === BOLD_LEVEL;
  // A long paragraph gives only its start and its end. The paragraph of the quote always stays whole.
  const cut = ({ start, end }: Place): Place[] => {
    if (end - start <= MAX_ABOVE_CHARS || all[start] === "|") return [{ start, end }];
    const half = MAX_ABOVE_CHARS / 2;
    const [head, tail] = [all.lastIndexOf(" ", start + half), all.indexOf(" ", end - half) + 1];
    return [{ start, end: head > start ? head : start + half }, { start: tail > 0 && tail < end ? tail : end - half, end }];
  };
  const lastPlaces = ({ blocks, title }: Node): Place[] => (blocks.length === 0 ? [title!] : [...leadsOf(all, blocks, blocks.length - 1), blocks.at(-1)!].flatMap(cut));
  const titlePlaces = ({ title }: Node): Place[] => (title === null ? [] : [title]);
  const firstPlaces = ({ blocks }: Node): Place[] => blocks.filter(({ kind }) => kind === "text").slice(0, 1).flatMap(cut);
  // The paragraphs before a place, up to MAX_ABOVE_CHARS and at least one. One of them can be the line that turns the quote.
  const nearPlaces = ({ blocks }: Node, start: number): Place[] => {
    const before = blocks.filter(({ end }) => end <= start);
    return before.filter((block, index) => index === before.length - 1 || start - block.start <= MAX_ABOVE_CHARS).flatMap(cut);
  };
  const parentPlaces = (node: Node): Place[] => [...titlePlaces(node), ...(node.end - node.start <= MAX_ABOVE_CHARS ? node.blocks : [...firstPlaces(node), ...lastPlaces(node)])];

  // The end of the section before a section, when it can be a title of the section: a bold title with its text, or one line
  // with no full stop at its end. The last item of a list is not a title.
  const endBefore = ({ section }: Node): [Node, Place[]][] => {
    const node = nodes.filter((one) => one.section < section).at(-1);
    if (node === undefined) return [];
    if (isBold(node)) return [[node, parentPlaces(node)]];
    const [before, last] = [node.blocks.at(-2), node.blocks.at(-1)];
    const isLine = last !== undefined && (last.kind === "text" || (last.kind === "item" && before?.kind !== "item")) && !/\n|\.["'”’)\]*_]*$/.test(sliceOf(all, last));
    return isLine ? [[node, cut(last)]] : [];
  };
  // The nodes above a node, in order, each with its places.
  const placesAbove = (index: number): [Node, Place[]][] => {
    const { parents, intros } = aboveNode(index);
    const found: [Node, Place[]][] = [...parents.map((node): [Node, Place[]] => [node, parentPlaces(node)]), ...intros.map((node): [Node, Place[]] => [node, lastPlaces(node)]), ...[nodes[index]!, ...parents.filter(({ isSection }) => isSection)].flatMap(endBefore)];
    return [...new Set(found.map(([node]) => node))].sort((a, b) => a.start - b.start).map((node) => [node, found.filter(([one]) => one === node).flatMap(([, places]) => places)]);
  };
  const startOf = (places: readonly Place[]) => nodes[nodeAt(Math.min(...places.map(({ start }) => start)))]!.start;

  // The end of the sections that are under the section of a node.
  const endUnder = (index: number) => {
    const { section } = nodes[index]!;
    let end = index;
    while (end + 1 < nodes.length && (nodes[end + 1]!.section === section || aboveNode(end + 1).parents.some((node) => node.section === section && node.isSection))) end += 1;
    return nodes[end]!.end;
  };

  // The title of a section can be an item of a list: "Decline if:" and then "2. Dogs that bite" at the start of a line.
  let plain: Block[] | undefined;
  const titleLeads = ({ title }: Node): Place[] => {
    plain ??= blocksOf(all, []);
    const at = plain.findIndex(({ start }) => start === title!.start);
    return plain[at]?.kind === "item" ? leadsOf(all, plain, at) : [];
  };

  const ownPlaces = (quote: Place, index: number, final: number): Place[] => {
    const { title } = nodes[index]!;
    const blocks = nodes.slice(index, final + 1).flatMap((node) => [...titlePlaces(node), ...node.blocks] as Block[]);
    const first = blocks.findIndex(({ end }) => end > quote.start);
    const last = blocks.filter(({ start }) => start < quote.end).length - 1;
    if (first === -1 || last < first) return [quote];
    const own = { start: Math.min(quote.start, blocks[first]!.start), end: Math.max(quote.end, blocks[lastOf(all, blocks, last)]!.end) };
    return [...(blocks[first] === title ? titleLeads(nodes[index]!) : leadsOf(all, blocks, first)), own];
  };

  return {
    around: (quote) => {
      const [index, final] = [nodeAt(quote.start), nodeAt(quote.end - 1)];
      const node = nodes[index]!;
      const own = ownPlaces(quote, index, final);
      const start = Math.min(...own.map((place) => place.start));
      const section = nodes.filter((one) => one.section === node.section);
      const isShort = sections[node.section]!.text.length <= MAX_ABOVE_CHARS;
      const near = isShort ? section.flatMap((one) => [...titlePlaces(one), ...one.blocks]) : [...titlePlaces(node), ...firstPlaces(node), ...nearPlaces(node, start)];
      const places = [...placesAbove(index).flatMap(([, list]) => list), ...near, ...own];
      return markedText(all, partsOf(all, places, startOf(places), Math.max(endUnder(index), endUnder(final))), quote);
    },
    whole: (quote) => {
      const [index, final] = [nodeAt(quote.start), nodeAt(quote.end - 1)];
      const first = nodes.findIndex(({ section }) => section === nodes[index]!.section);
      const { parents, intros } = aboveNode(index);
      const places = [...parents, ...intros, ...placesAbove(index).flatMap(([, list]) => list), { start: nodes[first]!.start, end: Math.max(endUnder(index), endUnder(final)) }].map(({ start, end }) => ({ start, end }));
      return markedText(all, partsOf(all, places, startOf(places), 0), quote);
    },
    above: (section) => {
      const index = nodes.findIndex((node) => node.section === section);
      return index === -1 ? [] : placesAbove(index).map(([node, places]) => textsOf(all, partsOf(all, places, Math.min(...places.map(({ start }) => start)), node.end)).join("\n"));
    },
    parents: (section) => {
      const index = nodes.findIndex((node) => node.section === section);
      return index === -1 ? [] : aboveNode(index).parents.filter((node) => node.isSection).map((node) => node.section);
    },
    lead: (at) => {
      const { blocks } = nodes[nodeAt(at)]!;
      const block = blocks.findIndex(({ end }) => end > at);
      if (blocks[block]?.kind !== "item") return null;
      const texts = leadsOf(all, blocks, block).map((place) => sliceOf(all, place).replace(LIST_MARK, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?]) /).at(-1) ?? "");
      return texts.length === 0 ? null : texts.join(" ");
    },
    before: (at) => {
      const index = nodeAt(at);
      const node = nodes[index]!;
      const inSection = aboveNode(index).parents.filter(({ section }) => section === node.section);
      const block = node.blocks.findIndex(({ end }) => end > at);
      const withRuleLine = (place: Place): Place => {
        const next = node.blocks[node.blocks.findIndex(({ start }) => start === place.start) + 1];
        return isRuleLine(all, next) ? { start: place.start, end: next!.end } : place;
      };
      const leads = block === -1 ? [] : leadsOf(all, node.blocks, block).map(withRuleLine);
      // The piece has the title of its section.
      const title = sectionOf(node)?.title;
      const places = [...inSection.flatMap(parentPlaces), ...titlePlaces(node), ...firstPlaces(node), ...leads.flatMap(cut)].filter((place) => place !== title && place.start < at).map(({ start, end }) => ({ start, end: Math.min(end, at) }));
      return places.length === 0 ? "" : `${textsOf(all, partsOf(all, places, Math.max(startOf(places), title?.end ?? 0), at)).join("\n")}\n`;
    },
  };
}
