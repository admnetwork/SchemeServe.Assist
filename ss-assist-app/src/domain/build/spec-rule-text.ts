import { headingText, type SpecSection } from "./spec-sections";

// The text of the specification around the words that a model quoted (slice 11 Task 34). A part of a rule can say the opposite:
// "refer a kennel over 20 dogs" is in "Do not refer a kennel over 20 dogs". Code does not judge if a line changes a rule, and
// it has no list of words for that. It always shows the same places:
// - the whole paragraph, or the whole row or item. A row has the header and the filled cells above it. An item has its
//   parents, the items under it, and its introduction
// - the title of the section and its first paragraph
// - each title that the section is under, with the text between that title and the next one. A long text gives its first
//   and its last paragraph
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
const RULE_LINE = /^[\s|:-]*-[\s|:-]*$/;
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

// The rows above a row that say what its empty first cells mean: the nearest filled cell, and a row with only a first cell,
// which is a title of the rows under it.
function groupRows(text: string, blocks: readonly Block[], index: number, top: number): Place[] {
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
  const rows: Place[] = [];
  for (let at = index - 1; at >= top + (isRuleLine(text, blocks[top + 1]) ? 2 : 0) && (empty > 0 || !hasTitle); at -= 1) {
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

// The rows and the items that a block needs above it, and the line that introduces its table or its list.
function leadsOf(text: string, blocks: readonly Block[], index: number): Place[] {
  const { kind, indent } = blocks[index]!;
  let at = index - 1;
  if (kind === "row") {
    while (blocks[at]?.kind === "row") at -= 1;
    const top = at + 1;
    const header = isRuleLine(text, blocks[top + 1]) && index > top ? [blocks[top]!] : [];
    const intro = blocks[at];
    const isIntro = intro !== undefined && (intro.kind === "text" || endsWithColon(text, intro));
    return [...(isIntro ? [...leadsOf(text, blocks, at), intro] : []), ...header, ...groupRows(text, blocks, index, top)];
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

// A longer text above a section gives only its first and its last paragraph.
const MAX_ABOVE_CHARS = 600;

const NUMBER = /^(\d{1,3}(?:\.\d{1,3})*)\.?\s/;
// The level of a bold line, and of a title with no "#".
const [BOLD_LEVEL, PLAIN_LEVEL] = [7, 8];

// A title with the text up to the next one. title is null for a text with no title, at the start. number is only for a
// section. depth is the count of the groups of the number, or the level. blocks has the text without the title.
type Node = Place & { section: number; title: Block | null; isSection: boolean; number: string; level: number; depth: number; blocks: Block[] };

function nodesOf({ title, text }: SpecSection, section: number, offset: number): Node[] {
  const nodes: Node[] = [];
  for (const block of blocksOf(text, [title])) {
    const place = { ...block, start: block.start + offset, end: block.end + offset };
    const isTitle = block.kind === "heading";
    if (!isTitle && nodes.length > 0) {
      nodes.at(-1)!.blocks.push(place);
      continue;
    }
    const line = sliceOf(text, block);
    const isSection = isTitle && nodes.length === 0 && headingText(line) === title;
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
  // The titles and the texts above a section, without its own title.
  above: (section: number) => string[];
  // The text that a piece of a section needs before it, when the piece starts at a place of cutsIn.
  before: (at: number) => string;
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
      const isIntro = last === undefined ? node.title !== null && !node.isSection && node.level === BOLD_LEVEL : last.kind !== "row" && endsWithColon(all, last);
      if (isIntro && next === depth && next < introDepth) {
        introDepth = next;
        found.intros.push(node);
      }
    }
    ancestors.set(index, found);
    return found;
  };

  const lastPlaces = ({ blocks, title }: Node): Place[] => (blocks.length === 0 ? [title!] : [...leadsOf(all, blocks, blocks.length - 1), blocks.at(-1)!]);
  const titlePlaces = ({ title }: Node): Place[] => (title === null ? [] : [title]);
  const firstPlaces = ({ blocks }: Node): Place[] => blocks.filter(({ kind }) => kind === "text").slice(0, 1);
  const parentPlaces = (node: Node): Place[] => [...titlePlaces(node), ...(node.end - node.start <= MAX_ABOVE_CHARS ? node.blocks : [...firstPlaces(node), ...lastPlaces(node)])];
  const placesAbove = (index: number): Place[] => {
    const { parents, intros } = aboveNode(index);
    return [...parents.flatMap(parentPlaces), ...intros.flatMap(lastPlaces)];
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
      const places = [...placesAbove(index), ...titlePlaces(node), ...firstPlaces(node), ...ownPlaces(quote, index, final)];
      return markedText(all, partsOf(all, places, startOf(places), Math.max(endUnder(index), endUnder(final))), quote);
    },
    whole: (quote) => {
      const [index, final] = [nodeAt(quote.start), nodeAt(quote.end - 1)];
      const first = nodes.findIndex(({ section }) => section === nodes[index]!.section);
      const { parents, intros } = aboveNode(index);
      const places = [...parents, ...intros, { start: nodes[first]!.start, end: Math.max(endUnder(index), endUnder(final)) }].map(({ start, end }) => ({ start, end }));
      return markedText(all, partsOf(all, places, startOf(places), 0), quote);
    },
    above: (section) => {
      const index = nodes.findIndex((node) => node.section === section);
      const places = index === -1 ? [] : placesAbove(index);
      return places.length === 0 ? [] : textsOf(all, partsOf(all, places, startOf(places), nodes[index]!.start));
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
      // A very long paragraph gives only its first line, because the piece can be a part of it.
      const short = ({ start, end }: Place): Place => ({ start, end: end - start <= MAX_ABOVE_CHARS ? end : Math.min(end, (all.indexOf("\n", start) + 1 || end + 1) - 1) });
      // The piece has the title of its section.
      const title = sectionOf(node)?.title;
      const places = [...inSection.flatMap(parentPlaces), ...titlePlaces(node), ...firstPlaces(node), ...leads].filter((place) => place !== title && place.start < at).map(short);
      return places.length === 0 ? "" : `${textsOf(all, partsOf(all, places, Math.max(startOf(places), title?.end ?? 0), at)).join("\n")}\n`;
    },
  };
}
