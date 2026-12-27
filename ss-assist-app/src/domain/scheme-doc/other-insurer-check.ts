import { strFromU8, unzipSync } from "fflate";
import type { DocxRun, DocxText } from "../office/docx";
import { plainOf, type MarkdownBlock } from "../office/markdown";
import { type Specification, type SpecSection } from "./document";
import type { InsurerVersion } from "./insurer";
import { sourceKey, type Fact, type SchemeFacts } from "./types";

// The last look at a document for one insurer (slice 13 Task 34). insurer.ts filters the facts by their marks, and a mark says nothing on a
// name in a text. So this looks for the names, the ids, the endorsement codes, and the document names of the other insurers in each text of
// the document, also in the summary and in the edits of a person. The person decides on each match.
// notShown looks at the text of the finished file. It finds a text that came into the file on another path.

// Matching

// The words of a text, with no case, no accents, and no signs. "&" and "and" are no words here. A word ends also between a small and a
// capital letter, and between a letter and a digit, so "QuillonAssurance" has two words. from and to are places in the text.
type Word = Readonly<{ text: string; from: number; to: number }>;
// These signs stand inside a word and show nothing. A hyphen at the end of a line can break a word, and the match joins the two parts.
const NO_WIDTH = /[\u00AD\u200B-\u200D\u2060\uFEFF]/;
const WORD_PART = /\p{Lu}?[\p{Ll}\p{M}\p{Lo}\p{Lm}]+|\p{Lu}+(?!\p{Ll})|\p{Lu}|\p{N}+/gu;

function wordsIn(text: string): Word[] {
  // NFKC joins a letter and its accent, and gives a wide letter its usual form. A place then can differ by a few signs, so the
  // text of a match comes from the same form.
  return [...text.matchAll(WORD_PART)].flatMap((found) => {
    const word = found[0].normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    return word === "" || word === "and" ? [] : [{ text: word, from: found.index, to: found.index + found[0].length }];
  });
}
const cleanText = (text: string): string => [...text.normalize("NFKC")].filter((sign) => !NO_WIDTH.test(sign)).join("");
export const squeeze = (text: string): string => wordsIn(cleanText(text)).map((word) => word.text).join("");

// The names of an insurer: in full, with no legal form, and the words that are its own, such as "Quillon" of "Quillon Assurance Ltd".
const LEGAL_FORM = /[\s,]+(?:limited|ltd|plc|llp|inc|sa|se|ag|nv)\.?$/i;
const COMMON_WORDS: ReadonlySet<string> = new Set("the of insurance insurances insurer insurers assurance company co corporation group holdings underwriting underwriter underwriters mutual general service services international europe european uk limited ltd plc llp inc sa se ag nv".split(" "));
// The first own word is also a name, such as "Fabrikant" of "Fabrikant Fire & Marine". These first words are normal words of a scheme.
const USUAL_FIRST_WORDS: ReadonlySet<string> = new Set("accident british casualty commercial fire first home liability life london marine motor national new property royal united".split(" "));
function insurerNames(name: string): { whole: string[]; own: string; first: string } {
  const words = cleanText(name).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  while (words.length > 0 && COMMON_WORDS.has(words.at(-1)!.toLowerCase())) words.pop();
  while (words.length > 0 && COMMON_WORDS.has(words[0]!.toLowerCase())) words.shift();
  return { whole: [squeeze(name), squeeze(name.trim().replace(LEGAL_FORM, ""))].filter(Boolean), own: squeeze(words.join(" ")), first: USUAL_FIRST_WORDS.has(words[0]?.toLowerCase() ?? "") ? "" : squeeze(words[0] ?? "") };
}

export type Hit = Readonly<{ name: string; from: number; to: number }>;
// blind has what the search cannot look for, in words for the person.
export type OtherInsurerSearch = Readonly<{ find: (text: string) => readonly Hit[]; blind: readonly string[] }>;

// A number with no sign of an amount beside it.
const NUMBER = /(?<![\p{L}\p{N}.,£$€-])\d{3,}(?![\p{L}\p{N}%]|[.,]\d)/gu;
const INSURER_ID = /\binsurer(?:\s+id)?\s*(?:no\.?|number|[:#])?\s*(\d+)(?!\p{N})/giu;
// A system id of SchemeServe has a form that no normal word has, such as ShopType or Stock_Value. Another id, such as Postcode, is a normal
// word, so the search does not find it.
const SYSTEM_ID = /(?<![\p{L}\p{N}_])[A-Za-z][A-Za-z0-9_]*(?![\p{L}\p{N}_])/gu;
const isSystemForm = (name: string): boolean => /[a-z][A-Z]|_/.test(name);

const quoted = (text: string): string => `“${text.trim()}”`;

export function otherInsurerSearch({ facts: all, counts, gaps }: SchemeFacts, { insurer, left }: InsurerVersion): OtherInsurerSearch {
  const blind: string[] = [];
  // The words of a name, and the name for the person. undefined is a name that the document can have. The insurers have a list of their own,
  // so a document of this insurer with the name "Schedule of Quillon" does not hide the name "Quillon".
  type Names = Map<string, string | undefined>;
  const insurerWords: Names = new Map();
  const itemWords: Names = new Map();
  const numbers = new Map<string, string>();
  const systemIds = new Map<string, string>();
  const insurerIds = new Set<string>();
  const out = new Set(left.map(({ source }) => sourceKey(source)));
  const isOut = (fact: Fact) => out.has(sourceKey(fact.source));

  // First each name that belongs to the document. It wins over the same name of another item.
  const own = insurerNames(insurer.name);
  for (const name of own.whole) insurerWords.set(name, undefined);
  for (const fact of all) {
    if (isOut(fact)) continue;
    if (fact.kind === "endorsement") for (const text of [fact.data.code, fact.data.title]) if (text) itemWords.set(squeeze(text), undefined);
    if (fact.kind === "document" && fact.data.name) itemWords.set(squeeze(fact.data.name), undefined);
  }
  const add = (names: Names, key: string, name: string) => {
    if (key !== "" && !names.has(key)) names.set(key, name);
  };

  if (counts.insurers === null || counts.insurers === 0 || gaps.some(({ part, source }) => part === "insurers" && source === undefined)) blind.push("Assist does not know all the insurers of the scheme.");
  const short: string[] = [];
  for (const fact of all) {
    if (fact.kind === "insurer" && fact.data.insurerId !== insurer.insurerId) {
      const { insurerId, name } = fact.data;
      insurerIds.add(String(insurerId));
      if (name === null) {
        blind.push(`Assist does not know the name of insurer ${insurerId}.`);
        continue;
      }
      const label = `insurer ${quoted(name)}`;
      const other = insurerNames(name);
      if (other.whole.length === 0 || other.whole.some((one) => own.whole.includes(one))) blind.push(`The name of insurer ${insurerId}, ${quoted(name)}, is the same as the name of this insurer, or Assist cannot read it.`);
      for (const one of other.whole) add(insurerWords, one, label);
      // "Synthetic" says nothing when this insurer is "Synthetic Mutual" and the other one is "Synthetic General".
      for (const one of [other.own, other.first]) if (one.length > 2 && !own.own.startsWith(one)) add(insurerWords, one, label);
    }
    if (fact.kind === "endorsement" && isOut(fact)) {
      const { code, title } = fact.data;
      const key = squeeze(code ?? "");
      if (key !== "" && !itemWords.has(key)) {
        if (/^\d+$/.test(key) ? key.length < 3 : key.length < 2) short.push(quoted(code!));
        else if (/^\d+$/.test(key)) numbers.set(key, `endorsement ${quoted(code!)}`);
        else add(itemWords, key, `endorsement ${quoted(code!)}`);
      }
      // A short title, such as "Fire", is a normal word of many texts.
      if (title && wordsIn(title).length > 2) add(itemWords, squeeze(title), `endorsement ${quoted(title)}`);
    }
    if (fact.kind === "document" && isOut(fact) && fact.data.name) add(itemWords, squeeze(fact.data.name), `document ${quoted(fact.data.name)}`);
    if (fact.kind === "note") add(itemWords, squeeze(fact.data.author), `author ${quoted(fact.data.author)}`);
    if (fact.kind === "question") {
      for (const name of [fact.data.name, ...(fact.data.columns ?? []).map((column) => column.name)]) if (name && isSystemForm(name)) systemIds.set(name, `system id ${name}`);
    }
    // An id with fewer digits is like each other number of the document.
    if (/^\d{4,}$/.test(fact.source.id)) numbers.set(fact.source.id, `id ${fact.source.id} of ${fact.kind === "insurer" ? "an insurer" : "SchemeServe"}`);
  }
  if (short.length > 0) blind.push(`These endorsement codes are too short for a search: ${[...new Set(short)].join(", ")}.`);
  const partly = (["endorsements", "documents"] as const).filter((part) => counts[part] === null);
  if (partly.length > 0) blind.push(`Assist did not read all the ${partly.join(" and all the ")}, so it does not know each name of them.`);

  // The names of one list in a text. The longest name wins, so "Synthetic Fire & Marine" does not also count as "Synthetic Fire".
  const longestOf = (names: Names) => Math.max(0, ...[...names.keys()].map((name) => name.length));
  const lists = [insurerWords, itemWords].map((names) => ({ names, longest: longestOf(names) }));
  const inWords = (words: readonly Word[], { names, longest }: (typeof lists)[number]): Hit[] => {
    const found: { name: string | undefined; from: number; to: number }[] = [];
    words.forEach(({ from }, index) => {
      let joined = "";
      for (let at = index; at < words.length && joined.length < longest; at += 1) {
        joined += words[at]!.text;
        if (names.has(joined)) found.push({ name: names.get(joined), from, to: words[at]!.to });
      }
    });
    const taken: typeof found = [];
    for (const one of found.sort((a, b) => b.to - b.from - (a.to - a.from))) if (!taken.some((other) => one.from < other.to && other.from < one.to)) taken.push(one);
    return taken.flatMap(({ name, from, to }) => (name === undefined ? [] : [{ name, from, to }]));
  };
  const cache = new Map<string, readonly Hit[]>();
  const search = (given: string): readonly Hit[] => {
    const text = cleanText(given);
    const words = wordsIn(text);
    const hits = lists.flatMap((list) => inWords(words, list));
    const tokens = (pattern: RegExp, nameOf: (match: RegExpMatchArray) => string | undefined) => {
      for (const match of text.matchAll(pattern)) {
        const name = nameOf(match);
        if (name !== undefined) hits.push({ name, from: match.index!, to: match.index! + match[0].length });
      }
    };
    tokens(INSURER_ID, ([, id]) => (insurerIds.has(id!) && !numbers.has(id!) ? `id ${id} of an insurer` : undefined));
    tokens(NUMBER, ([id]) => numbers.get(id));
    tokens(SYSTEM_ID, ([name]) => systemIds.get(name));
    return hits.sort((a, b) => a.from - b.from);
  };
  const find = (text: string): readonly Hit[] => {
    const known = cache.get(text);
    if (known !== undefined) return known;
    const hits = search(text);
    cache.set(text, hits);
    return hits;
  };
  return { find, blind };
}

// The texts of a document

// kind says what the text is, for the amounts.
type TextPlace = Readonly<{ place: string; kind: "title" | "free" | "other" }>;
type Change = (text: DocxText, place: TextPlace) => DocxText;

const FREE_LABELS: ReadonlySet<string> = new Set(["Reason: ", "Wording: ", "Help text: ", "Information text: "]);
const labelOf = (text: DocxText): string => (typeof text === "string" ? "" : typeof text[0] === "object" && text[0].bold ? text[0].text : "");

function changeBlock(block: MarkdownBlock, change: Change, at: (kind?: TextPlace["kind"]) => TextPlace, isSummary: boolean): MarkdownBlock {
  const kindOf = (text: DocxText) => (isSummary || FREE_LABELS.has(labelOf(text)) ? "free" : "other");
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return { ...block, text: change(block.text, at(kindOf(block.text))) };
    case "list":
      return { ...block, items: block.items.map((item) => change(item, at(kindOf(item)))) };
    case "table":
      return { ...block, head: block.head.map((cell) => change(cell, at())), rows: block.rows.map((row) => row.map((cell) => change(cell, at(/(?:Help|Information) text: /.test(plainOf(cell)) ? "free" : "other")))) };
    case "quote":
      return { ...block, head: plainOf(change(block.head, at())), text: plainOf(change(block.text, at("free"))) };
    case "pageBreak":
      return block;
  }
}

function changeSection(section: SpecSection, change: Change): SpecSection {
  const own = { place: section.title, kind: "other" } as const;
  return {
    ...section,
    title: plainOf(change(section.title, own)),
    ...(section.lead === undefined ? {} : { lead: plainOf(change(section.lead, own)) }),
    entries: section.entries.map((entry) => {
      const head = entry.blocks.find((block) => block.kind === "heading");
      const place = head === undefined ? section.title : `${section.title}, ${plainOf(head.text)}`;
      return { ...entry, blocks: entry.blocks.map((block) => changeBlock(block, change, (kind = "other") => ({ place, kind }), section.id === "summary")) };
    }),
  };
}

// The same document with each text changed. One function reads and changes the texts, so no text is out of one of the two.
function changeTexts(document: Specification, change: Change): Specification {
  const { title, gapLine, sections, notes, forInsurer } = document;
  const one = (text: string, place: string) => plainOf(change(text, { place, kind: "other" }));
  return {
    ...document,
    title: plainOf(change(title, { place: "Title", kind: "title" })),
    ...(gapLine === undefined ? {} : { gapLine: one(gapLine, "Title") }),
    sections: sections.map((section) => changeSection(section, change)),
    notes: notes.map((note) => ({ ...note, item: one(note.item, "Notes of the authors") })),
    ...(forInsurer === undefined ? {} : { forInsurer: { ...forInsurer, header: one(forInsurer.header, "Head of each page") } }),
  };
}

function textsOf(document: Specification): (TextPlace & { text: string })[] {
  const texts: (TextPlace & { text: string })[] = [];
  changeTexts(document, (text, place) => (texts.push({ ...place, text: plainOf(text) }), text));
  return texts;
}

// The matches

export type Decision = "keep" | "leave";
// One text with a match. key has the whole text and the names, so a new or a changed text has no decision. text is the part around the first match.
export type Match = Readonly<{ key: string; names: readonly string[]; text: string; places: readonly string[] }>;

const otherKey = (text: string, names: readonly string[]): string => JSON.stringify(["other", text, names]);
const amountKey = (text: string): string => JSON.stringify(["amount", text]);
const namesOf = (search: OtherInsurerSearch, text: string): string[] => [...new Set(search.find(text).map(({ name }) => name))];

const AROUND = 80;
function partOf(given: string, from: number, to: number): string {
  const text = cleanText(given);
  const [start, end] = [Math.max(0, from - AROUND), Math.min(text.length, to + AROUND)];
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

function collect(texts: readonly { place: string; text: string }[], read: (text: string) => Pick<Match, "key" | "names" | "text"> | undefined): Match[] {
  const matches = new Map<string, Match>();
  for (const { place, text } of texts) {
    const found = read(text);
    if (found === undefined) continue;
    const before = matches.get(found.key)?.places ?? [];
    matches.set(found.key, { ...found, places: before.includes(place) ? before : [...before, place] });
  }
  return [...matches.values()];
}

// Each text with data of another insurer, or with an id. The same text at two places is one match.
export const othersIn = (document: Specification, search: OtherInsurerSearch): Match[] =>
  collect(textsOf(document), (text) => {
    const names = namesOf(search, text);
    if (names.length === 0) return undefined;
    const { from, to } = search.find(text)[0]!;
    return { key: otherKey(text, names), names, text: partOf(text, from, to) };
  });

// An amount with a currency sign or a percent sign, or with its words.
const AMOUNT = /\p{Sc}\s*\d|(?<!\p{L})(?:GBP|EUR|USD)\s*\d|\d\s*(?:\p{Sc}|[%\u2030\uFF05]|(?:per\s?cent|percent|pounds?|GBP|EUR|USD)(?!\p{L}))/iu;

// The amounts in the reasons, the wordings, the help texts, the notes, and the summary.
export const amountsIn = (document: Specification): Match[] =>
  collect(textsOf(document).filter(({ kind }) => kind === "free"), (text) => {
    const found = AMOUNT.exec(text);
    return found === null ? undefined : { key: amountKey(text), names: [], text: partOf(text, found.index, found.index + found[0].length) };
  });

export const LEFT_OUT_TEXT = "Left out by the sender";

// The document with each text that the person leaves out. A text goes as a whole, and its label stays.
export function withDecisions(document: Specification, search: OtherInsurerSearch, decisions: ReadonlyMap<string, Decision>): Specification {
  if (![...decisions.values()].includes("leave")) return document;
  return changeTexts(document, (given, { kind }) => {
    const text = plainOf(given);
    const isLeft = decisions.get(amountKey(text)) === "leave" || decisions.get(otherKey(text, namesOf(search, text))) === "leave";
    if (!isLeft) return given;
    if (kind === "title") return document.forInsurer?.plainTitle ?? LEFT_OUT_TEXT;
    const label = labelOf(given);
    return label === "" || search.find(label).length > 0 ? LEFT_OUT_TEXT : ([{ text: label, bold: true }, LEFT_OUT_TEXT] satisfies DocxRun[]);
  });
}

// The finished file

// The texts of a Markdown file: one for each paragraph, line of a list, and cell. A quote has one for each paragraph.
export const markdownTexts = (markdown: string): string[] =>
  markdown
    .split(/\n>?\n|\n(?=- |\|)|(?<!\\)\|/)
    .map((text) => text.replace(/^(?:#+|-|>) /, "").replace(/\\?\n> /g, "\n").replace(/\*\*/g, "").replace(/\\([^\p{L}\p{N}\s])/gu, "$1").trim())
    .filter((text) => text !== "" && text !== ">");

const XML_SIGNS: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// A sign by its number, such as "&#10;" for the end of a line.
function signOf(name: string): string | undefined {
  const [, hex, decimal] = /^#(?:x([0-9a-f]{1,6})|(\d{1,7}))$/i.exec(name) ?? [];
  const code = hex === undefined ? Number(decimal) : parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
}
// The texts of each part of a Word file: one for each paragraph, and the title.
export function docxTexts(bytes: Uint8Array): string[] {
  return Object.values(unzipSync(bytes)).flatMap((part) =>
    strFromU8(part)
      .split(/<\/w:p>|<\/dc:[a-z]+>/)
      .map((xml) => xml.replace(/<w:br\/>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<[^>]*>/g, "").replace(/&(#?\w+);/g, (all, name: string) => XML_SIGNS[name] ?? signOf(name) ?? all).trim())
      .filter((text) => text !== ""),
  );
}

// The names in the texts of a file that no text of the document has. The person decided on each match of the document, so a name that is
// not there came into the file on another path, and nobody saw it.
export function notShown(document: Specification, search: OtherInsurerSearch, texts: readonly string[]): string[] {
  const found = texts.filter((text) => search.find(text).length > 0);
  if (found.length === 0) return [];
  const known = textsOf(document).map(({ text }) => squeeze(text));
  return [...new Set(found.filter((text) => !known.some((one) => one.includes(squeeze(text)))).flatMap((text) => namesOf(search, text)))];
}
