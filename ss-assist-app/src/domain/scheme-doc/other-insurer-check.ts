import { strFromU8, unzipSync } from "fflate";
import { withoutMarks } from "../office/xlsx-write";
import type { InsurerName, InsurerVersion } from "./insurer";
import type { SchemeSummary } from "./summary";
import { PART_TITLE, warningLine } from "./summary-section";
import { sourceKey, type Fact, type FactSource, type SchemeFacts } from "./types";

// The search for data of the other insurers in a document for one insurer (slice 13 Task 34). insurer.ts filters the facts by their marks,
// and a mark says nothing on a name in a text. So this looks in each text of the facts that go in, and in each sentence of the summary.
// The person decides on each match. A match that the person leaves out takes its item out of the facts (InsurerChoice.leave).
// notShown looks at the text of the finished file. It finds a text that came into the file on another path.
// A word that would match in too many texts is in words, and the page lists its places (placesOf). What the search does not know is in unknown,
// and the person must look for it. A case that this code misses must be in one of the two: do not add a clever rule in its place.

// The words of a text

// The signs of HTML. Another name gives a space.
const SIGNS: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", szlig: "ß", pound: "£", euro: "€", percnt: "%" };
function signOf(name: string): string | undefined {
  const [, hex, decimal] = /^#(?:x([0-9a-f]{1,6})|(\d{1,7}))$/i.exec(name) ?? [];
  const code = hex === undefined ? Number(decimal) : parseInt(hex, 16);
  return code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
}
// "&eacute;" is "e" for the search.
const decoded = (text: string): string => text.replace(/&(#?\w{1,10});/g, (_all, name: string) => SIGNS[name] ?? signOf(name) ?? /^([A-Za-z])(?:acute|grave|circ|uml|tilde|cedil|ring|slash|caron)$/.exec(name)?.[1] ?? " ");
// These signs stand inside a word and show nothing.
const NO_WIDTH = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const cleanText = (text: string): string => decoded(text).normalize("NFKC").replace(NO_WIDTH, "");

// The letters that have no accent of their own.
const LETTERS: Readonly<Record<string, string>> = { ø: "o", ß: "ss", æ: "ae", œ: "oe", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" };
const plainWord = (word: string): string => word.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[øßæœłđðþı]/g, (letter) => LETTERS[letter]!);

// The words of a clean text, with no case, no accents, and no signs. "and" is no word here. A word ends also between a small and a capital
// letter, and between a letter and a digit, so "QuillonAssurance" has two words. The search joins the words again, so a hyphen, a space, or
// a line end inside a name makes no difference.
type Word = Readonly<{ text: string; from: number; to: number }>;
const WORD_PART = /\p{Lu}?[\p{Ll}\p{M}\p{Lo}\p{Lm}]+|\p{Lu}+(?!\p{Ll})|\p{Lu}|\p{N}+/gu;
function wordsIn(text: string): Word[] {
  return [...text.matchAll(WORD_PART)].flatMap((found) => {
    const word = plainWord(found[0]);
    return word === "" || word === "and" ? [] : [{ text: word, from: found.index, to: found.index + found[0].length }];
  });
}
const squeeze = (text: string): string => wordsIn(cleanText(text)).map((word) => word.text).join("");
const quoted = (text: string): string => `“${text.trim()}”`;

// The names of an insurer

// These words say nothing alone, so the page does not name them.
const EMPTY_WORDS: ReadonlySet<string> = new Set("the of and in for a an limited ltd plc llp inc corp sa se ag nv bv co company corporation group holdings insurance insurances insurer insurers assurance underwriting underwriter underwriters service services uk".split(" "));
// Normal words of a scheme, of insurance, or of the document. The search takes them only as a part of a longer name.
const USUAL_WORDS: ReadonlySet<string> = new Set(
  (
    "accident agency agricultural alliance allied american assist association aviation bank bond britannia british broker brokers building business capital care casualty central church city claims classic client code commercial " +
    "community construction contents corporate cover credit cyber dental digital direct document east eastern employers energy engineering england equity europe european event excess exchange express facts family farm farmers federal financial " +
    "first fire fleet freight friends friendly general global great guarantee guardian health heritage home household indemnity independent industrial inter international international island land legal liability life listed living london loss lower " +
    "marine market medical merchant metropolitan model money motor mutual national new north northern office old one online pacific partners partnership personal pet planet premier premium professional property protection provident " +
    "prudential public quality reinsurance rental retail risk risks royal rural safe scheme scotland scottish select sender senior shop shops society solutions south southern special specialist specialty standard star state sterling stock " +
    "sun surety syndicate tax time title tower trade trades transport travel trust trustees union unit united universal value van vehicle wales warranty west western wholesale world"
  ).split(" "),
);
const isUsual = (word: string): boolean => USUAL_WORDS.has(word) || /^\d+$/.test(word);
const MIN_LETTERS = 3;
// From this length, a word of a name also counts inside a longer word, such as an address of an email.
const LONG_WORD = 5;

type NameWord = Readonly<{ shown: string; word: string }>;
const nameWords = (name: string): NameWord[] => name.split(/[^\p{L}\p{M}\p{N}]+/u).flatMap((shown) => (squeeze(shown) === "" ? [] : [{ shown, word: squeeze(shown) }]));

// whole has the name as it is, and with no legal form. shorter has the name with its last words removed one at a time, while more than one word
// stays. One of them is not a usual word, or two of them say something, such as "Legal & General". words has each word that can say who the insurer is.
function insurerNames(name: string): { whole: string[]; shorter: string[]; words: NameWord[] } {
  const parts = cleanText(name).split(/[\s(]+(?:t\s*\/\s*as?|trading\s+as|d\s*\/\s*b\s*\/\s*a|dba)[\s:]+/i);
  const each = parts.map((part) => {
    const all = nameWords(part);
    const shorter = all.map((_, index) => all.slice(0, all.length - index)).filter((words) => words.length > 1 && (words.filter(({ word }) => !EMPTY_WORDS.has(word)).length > 1 || words.some(({ word }) => !EMPTY_WORDS.has(word) && !isUsual(word))));
    const noForm = part.trim().replace(/[\s,]+(?:limited|ltd|plc|llp|inc|sa|se|ag|nv|bv)\.?$/i, "");
    return { whole: [part, noForm], shorter: shorter.map((words) => words.map(({ word }) => word).join("")), words: all.filter(({ word }) => !EMPTY_WORDS.has(word)) };
  });
  const long = (texts: string[]) => [...new Set(texts.filter((text) => text.length >= MIN_LETTERS))];
  return { whole: long([name, ...each.flatMap(({ whole }) => whole)].map(squeeze)), shorter: long(each.flatMap(({ shorter }) => shorter)), words: each.flatMap(({ words }) => words) };
}

// The search

// A word that the search does not look for alone. of says what it belongs to.
// isCode: the word is the code of an endorsement, and not a part of a name.
export type NormalWord = Readonly<{ word: string; of: string; isCode?: true }>;
// One text can give two parts: as it is, and with no HTML tags. from and to are places in text.
// key is that of the needle.
export type Hit = Readonly<{ key: string; name: string; from: number; to: number }>;
export type Found = Readonly<{ text: string; hits: readonly Hit[] }>;
export type OtherInsurerSearch = Readonly<{ find: (text: string) => readonly Found[]; words: readonly NormalWord[]; unknown: readonly string[] }>;

// words: the joined words of a name, and the name for the person. undefined is a name that the document can have. The insurers have a list
// of their own, so a document of this insurer with the name "Schedule of Quillon" does not hide the name "Quillon".
// inside: a word that also counts inside a longer word. codes: a code that counts only in capitals, or beside a word such as "endorsement".
type Names = Map<string, string | undefined>;
// own has the words of the name of this insurer.
type Needles = { own: ReadonlySet<string>; insurers: Names; items: Names; inside: Map<string, string>; codes: Map<string, string>; numbers: Map<string, string>; insurerIds: Map<string, string>; systemIds: Map<string, string> };
const noNeedles = (): Needles => ({ own: new Set(), insurers: new Map(), items: new Map(), inside: new Map(), codes: new Map(), numbers: new Map(), insurerIds: new Map(), systemIds: new Map() });

// A number with no sign of an amount beside it.
const NUMBER = /(?<![\p{L}\p{N}.,£$€-])\d{4,}(?![\p{L}\p{N}%]|[.,]\d)/gu;
const INSURER_ID = /\binsurer(?:\s+id)?\s*(?:no\.?|number|[:#])?\s*(\d+)(?!\p{N})/giu;
// A system id of SchemeServe has a form that no normal word has, such as ShopType or Stock_Value.
const SYSTEM_ID = /(?<![\p{L}\p{N}_])[A-Za-z][A-Za-z0-9_]*(?![\p{L}\p{N}_])/gu;
const isSystemForm = (name: string): boolean => /[a-z][A-Z]|_/.test(name);
const CODE_WORD = "(?:endorsements?|clauses?|codes?|wordings?)";

// The names of a list in the words of a text. The longest name wins, so "Synthetic Fire & Marine" does not also count as "Synthetic Fire".
function inWords(words: readonly Word[], names: Names, longest: number): Hit[] {
  const found: { key: string; name: string | undefined; from: number; to: number }[] = [];
  words.forEach(({ from }, index) => {
    let joined = "";
    for (let at = index; at < words.length && joined.length < longest; at += 1) {
      joined += words[at]!.text;
      if (names.has(joined)) found.push({ key: joined, name: names.get(joined), from, to: words[at]!.to });
    }
  });
  const taken: typeof found = [];
  for (const one of found.sort((a, b) => b.to - b.from - (a.to - a.from))) if (!taken.some((other) => one.from < other.to && other.from < one.to)) taken.push(one);
  return taken.flatMap(({ key, name, from, to }) => (name === undefined ? [] : [{ key, name, from, to }]));
}

function finder({ own, insurers, items, inside, codes, numbers, insurerIds, systemIds }: Needles): (text: string) => readonly Found[] {
  const lists = [insurers, items].map((names) => ({ names, longest: Math.max(0, ...[...names.keys()].map((name) => name.length)) }));
  const parts = [...inside];
  const either = [...codes.keys()].sort((a, b) => b.length - a.length).map((code) => code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const code = `(?<![\\p{L}\\p{N}])(${either})(?![\\p{L}\\p{N}])`;
  const codeForms = codes.size === 0 ? [] : [new RegExp(code, "gu"), new RegExp(`${CODE_WORD}\\W{0,3}(?:(?:no|number|code|id)\\W{1,3})?${code}`, "giu"), new RegExp(`${code}\\s+${CODE_WORD}`, "giu")];
  // The words of inside that stand in a longer word. A short one counts only at its start, such as "shop" in "shops".
  const longer = new Map<string, readonly (readonly [string, string])[]>();
  const partsIn = (word: string) => {
    const known = longer.get(word);
    if (known !== undefined) return known;
    const found = insurers.has(word) || own.has(word) ? [] : parts.filter(([part]) => word.length > part.length && (part.length >= LONG_WORD ? word.includes(part) : word.startsWith(part)));
    longer.set(word, found);
    return found;
  };
  const hitsIn = (text: string): Hit[] => {
    const words = wordsIn(text);
    const hits = lists.flatMap(({ names, longest }) => inWords(words, names, longest));
    const add = (key: string, name: string | undefined, from: number, length: number) => {
      if (name !== undefined && !hits.some((hit) => hit.name === name && hit.from < from + length && from < hit.to)) hits.push({ key, name, from, to: from + length });
    };
    for (const { text: word, from, to } of words) for (const [part, name] of partsIn(word)) add(part, name, from, to - from);
    codeForms.forEach((form, index) => {
      // Alone, a code counts only in capitals. A number has none.
      for (const match of text.matchAll(form)) if (index > 0 || /\p{Lu}/u.test(match[1]!)) add(match[1]!.toUpperCase(), codes.get(match[1]!.toUpperCase()), match.index, match[0].length);
    });
    for (const match of text.matchAll(INSURER_ID)) if (!numbers.has(match[1]!)) add(match[1]!, insurerIds.get(match[1]!), match.index, match[0].length);
    for (const match of text.matchAll(NUMBER)) add(match[0], numbers.get(match[0]), match.index, match[0].length);
    for (const match of text.matchAll(SYSTEM_ID)) add(match[0], systemIds.get(match[0]), match.index, match[0].length);
    return hits.sort((a, b) => a.from - b.from);
  };
  const cache = new Map<string, readonly Found[]>();
  return (given) => {
    const known = cache.get(given);
    if (known !== undefined) return known;
    const text = cleanText(given);
    const first = { text, hits: hitsIn(text) };
    // A tag can cut a name, and an address can stand in a tag. So the search reads the text two times.
    const bare = text.replace(/<\/?[a-z][^<>]*>/gi, "");
    const second = { text: bare, hits: bare === text ? [] : hitsIn(bare).filter(({ name }) => !first.hits.some((hit) => hit.name === name)) };
    const found = [first, second].filter(({ hits }) => hits.length > 0);
    cache.set(given, found);
    return found;
  };
}

// The needles of the names of the other insurers.
function addInsurers(needles: Needles, all: SchemeFacts, insurer: InsurerName, tell: (text: string) => void, skip: (word: NormalWord) => void) {
  const own = insurerNames(insurer.name);
  const ownWords = new Set(own.words.map(({ word }) => word));
  needles.own = ownWords;
  for (const name of own.whole) needles.insurers.set(name, undefined);
  const add = (key: string, name: string) => {
    if (!needles.insurers.has(key)) needles.insurers.set(key, name);
  };
  const others = all.facts.flatMap((fact) => (fact.kind === "insurer" && fact.data.insurerId !== insurer.insurerId ? [fact.data] : []));
  const named = others.flatMap(({ insurerId, name }) => {
    needles.insurerIds.set(String(insurerId), `id ${insurerId} of an insurer`);
    if (name !== null) return [{ insurerId, name, label: `insurer ${quoted(name)}`, names: insurerNames(name) }];
    tell(`Assist does not know the name of insurer ${insurerId}.`);
    return [];
  });
  // A whole name goes before a part of another name.
  for (const { label, names } of named) for (const one of names.whole) add(one, label);
  for (const { label, names } of named) for (const one of names.shorter) add(one, label);
  for (const { insurerId, name, label, names } of named) {
    if (names.whole.length === 0 || names.whole.some((one) => own.whole.includes(one))) tell(`The name of insurer ${insurerId}, ${quoted(name)}, is the same as the name of this insurer, or Assist cannot read it.`);
    const isSkipped = ({ word }: NameWord) => word.length < MIN_LETTERS || isUsual(word) || ownWords.has(word);
    for (const one of names.words) {
      if (isSkipped(one)) {
        skip({ word: one.shown, of: label });
        continue;
      }
      add(one.word, label);
      if (one.word.length >= LONG_WORD) needles.inside.set(one.word, label);
    }
  }
}

// The search for the names of the insurers only, for a value that a rule or a trigger tests.
export function insurerNameSearch(all: SchemeFacts, insurer: InsurerName): (text: string) => boolean {
  const needles = noNeedles();
  addInsurers(needles, all, insurer, () => undefined, () => undefined);
  const find = finder(needles);
  return (text) => find(text).length > 0;
}

// fixed has the texts that Assist itself writes in the document (fixedTexts of insurer-document.ts). A name that is also there would match in
// each document, so the search does not look for it.
export function otherInsurerSearch(all: SchemeFacts, { insurer, left }: Pick<InsurerVersion, "insurer" | "left">, fixed: readonly string[] = []): OtherInsurerSearch {
  const unknown: string[] = [];
  const normal: NormalWord[] = [];
  const needles = noNeedles();
  addInsurers(needles, all, insurer, (text) => unknown.push(text), (word) => normal.push(word));
  const { insurers, items, inside, codes, numbers, systemIds } = needles;
  const out = new Set(left.filter(({ kind, source }) => kind === source.kind).map(({ source }) => sourceKey(source)));
  const isOut = (fact: Fact) => out.has(sourceKey(fact.source));

  // First each name that belongs to the document. It wins over the same name of another item.
  for (const fact of all.facts) {
    if (isOut(fact)) continue;
    if (fact.kind === "endorsement") for (const text of [fact.data.code, fact.data.title]) if (text) items.set(squeeze(text), undefined);
    if (fact.kind === "document" && fact.data.name) items.set(squeeze(fact.data.name), undefined);
  }
  // A name of one word, such as "Fire" or "Schedule", is a normal word of many texts.
  const addName = (kind: string, name: string) => {
    const key = squeeze(name);
    if (key === "" || items.has(key)) return;
    if (wordsIn(cleanText(name)).length < 2) normal.push({ word: name, of: `${kind} ${quoted(name)}` });
    else items.set(key, `${kind} ${quoted(name)}`);
  };
  const addCode = (code: string) => {
    const key = squeeze(code);
    const label = `endorsement ${quoted(code)}`;
    if (key === "" || items.has(key)) return;
    if (/^\d{4,}$/.test(key)) numbers.set(key, label);
    else if (key.length >= 4 && /\d/.test(key)) items.set(key, label);
    else {
      codes.set(cleanText(code).trim().toUpperCase(), label);
      normal.push({ word: code, of: label, isCode: true });
    }
  };
  for (const fact of all.facts) {
    if (fact.kind === "endorsement" && isOut(fact)) {
      if (fact.data.code) addCode(fact.data.code);
      if (fact.data.title) addName("endorsement", fact.data.title);
    }
    if (fact.kind === "document" && isOut(fact) && fact.data.name) addName("document", fact.data.name);
    if (fact.kind === "note" && squeeze(fact.data.author).length >= MIN_LETTERS) items.set(squeeze(fact.data.author), `author ${quoted(fact.data.author)}`);
    if (fact.kind === "question") for (const name of [fact.data.name, ...(fact.data.columns ?? []).map((column) => column.name)]) if (name && isSystemForm(name)) systemIds.set(name, `system id ${name}`);
    // An id with fewer digits is like each other number of the document.
    if (/^\d{4,}$/.test(fact.source.id)) numbers.set(fact.source.id, `id ${fact.source.id} of ${fact.kind === "insurer" ? "an insurer" : "SchemeServe"}`);
  }

  // A name in the words of Assist. The loop ends, because each step takes at least one needle away.
  for (let find = finder(needles); ; find = finder(needles)) {
    const found = new Map(fixed.flatMap((text) => find(text).flatMap(({ text: read, hits }) => hits.map(({ key, name, from, to }) => [key, { word: squeeze(read.slice(from, to)) === key ? read.slice(from, to) : key, of: name }] as const))));
    if (found.size === 0) break;
    for (const list of [insurers, items, inside, codes, numbers, systemIds, needles.insurerIds]) for (const key of found.keys()) list.delete(key);
    normal.push(...found.values());
  }
  if (all.counts.insurers === null || all.counts.insurers === 0 || all.gaps.some(({ part, source }) => part === "insurers" && source === undefined)) unknown.push("Assist does not know all the insurers of the scheme.");
  const partly = (["endorsements", "documents"] as const).filter((part) => all.counts[part] === null);
  if (partly.length > 0) unknown.push(`Assist did not read all the ${partly.join(" and all the ")}, so it does not know each name of them.`);
  return { find: finder(needles), words: normal, unknown };
}

// The places of the normal words

// places has each place of the word in the document, with the words around it. of has all that the word belongs to.
// isName: the word can be a name in this place. The kind of its text decides (Field).
// isWhole: the person must look at each place, and not only at the names.
export type Place = Readonly<{ text: string; isName: boolean }>;
export type WordPlaces = Readonly<{ word: string; of: readonly string[]; places: readonly Place[]; isWhole?: true }>;
const NEAR = 40;

// A text of the scheme with its kind. The kind says if a capital letter in it can be a name.
// - name: the name of an item, such as an endorsement or a page. Each capital letter counts, also the first one.
// - option: an option or the title of a column. The same applies, but not in a title that has a capital letter in most of its words.
// - question: as an option, but the first word does not count, because each question starts with a capital letter.
// - written: a reason, a note, a help text, or a sentence that a person changed. A colleague writes about another insurer here, so each capital
//   letter counts.
// - wording: a capital letter counts only inside a sentence, because a wording can have hundreds of sentences.
// label stands before a name, an option, and a question on the page.
export type Field = Readonly<{ kind: "name" | "option" | "question" | "written" | "wording"; label: string; text: string }>;
export const writtenField = (text: string): Field => ({ kind: "written", label: "", text });

export function fieldsOf({ facts: { facts } }: Pick<InsurerVersion, "facts">): Field[] {
  const fields = facts.flatMap((fact): (readonly [Field["kind"], string, string | null | undefined])[] => {
    switch (fact.kind) {
      case "scheme":
        return [["name", "Scheme", fact.data.name]];
      case "page":
        return [["name", "Page", fact.data.title]];
      case "question": {
        const { columns = [] } = fact.data;
        return [
          ["question", "Question", fact.data.text],
          ...columns.map(({ text }) => ["option", "Column", text] as const),
          ...[fact.data, ...columns].flatMap(({ options, help, info, linkText }) => [...(options ?? []).map((option) => ["option", "Option", typeof option === "string" ? option : option?.value] as const), ...[help, info, linkText].map((text) => ["written", "", text] as const)]),
        ];
      }
      case "risk-group":
        return [["name", "Risk group", fact.data.name], ["name", "Risk group", fact.data.reportName]];
      case "charge":
        return [["name", "Charge", fact.data.name]];
      case "rule":
        return fact.data.actions.flatMap(({ parameters = [] }) => parameters.flatMap(({ name, value }) => (name === "Reason" ? [["written", "", value] as const] : [])));
      case "endorsement":
        return [["name", "Endorsement", fact.data.title], ["name", "Endorsement", fact.data.code], ["wording", "", fact.data.body]];
      case "document":
        return [["name", "Document", fact.data.name]];
      case "rating-values":
        return fact.data.rows.flatMap(({ actions }) => actions.flatMap(({ name, parameter }) => (/excess/i.test(name) ? [["name", "Excess", parameter] as const] : [])));
      case "note":
        return [["written", "", fact.data.text]];
      default:
        return [];
    }
  });
  return fields.flatMap(([kind, label, text]) => (text ? [{ kind, label, text }] : []));
}

const hasLetters = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
// Sentence case: most of the words after the first one have no capital letter. The word itself does not count.
function isSentenceCase(text: string, from: number, to: number): boolean {
  const others = [...text.matchAll(/\p{L}[\p{L}\p{N}'’-]*/gu)].slice(1).filter(({ index, 0: word }) => index >= to || index + word.length <= from);
  return others.filter(([word]) => /^\p{Lu}/u.test(word)).length * 2 <= others.length;
}
// The signs before a word that starts a sentence, or a text after a label.
const STARTS = /[.!?:;|(“”"]$/;
// A number that Assist gives to an item, such as "rule 101".
const ITEM_NUMBER = /(?:question|page|rule|endorsement|rating|table|row)s? $/i;

export const placesToSee = ({ places, isWhole }: WordPlaces): readonly Place[] => (isWhole ? places : places.filter(({ isName }) => isName));

// texts has the texts of the document that Assist did not write itself. fields has the texts of its facts. The name of this insurer does not
// count as a place.
export function placesOf({ words }: Pick<OtherInsurerSearch, "words">, insurer: InsurerName, texts: readonly string[], fields: readonly Field[] = []): WordPlaces[] {
  const needles = noNeedles();
  const byKey = new Map<string, { word: string; of: Set<string>; places: Place[]; isNumber: boolean }>();
  for (const { word, of, isCode } of words) {
    const key = squeeze(word);
    const known = byKey.get(key) ?? { word: word.trim(), of: new Set(), places: [], isNumber: false };
    byKey.set(key, known);
    known.of.add(of);
    if (/^\d/.test(key) && !isCode) known.isNumber = true;
    needles.insurers.set(key, key);
    if (key.length >= MIN_LETTERS && !/^\d+$/.test(key)) needles.inside.set(key, key);
  }
  for (const name of insurerNames(insurer.name).whole) if (!byKey.has(name)) needles.insurers.set(name, undefined);
  const find = finder(needles);
  // The document can cut a long text at the end of a paragraph or a line. The longest text comes first.
  const parts = fields.flatMap((field) => [...new Set([field.text, ...(field.kind === "written" || field.kind === "wording" ? [...field.text.split(/\n\s*\n/), ...field.text.split("\n")] : [])])].map((text) => ({ ...field, text: cleanText(text).trim() })));
  const clean = [...new Map(parts.filter(({ text }) => hasLetters(text)).map((field) => [`${field.kind}\n${field.text}`, field])).values()].sort((a, b) => b.text.length - a.text.length);
  const withWord = new Map<string, Field[]>();
  const fieldsWith = (word: string): Field[] => {
    const known = withWord.get(word) ?? clean.filter(({ text }) => text.includes(word));
    withWord.set(word, known);
    return known;
  };
  // The longest texts of the facts around a word, with its place in them.
  function around(read: string, from: number, to: number): { field: Field; at: number }[] {
    const found: { field: Field; at: number }[] = [];
    for (const field of fieldsWith(read.slice(from, to))) {
      const { length } = field.text;
      if (found.length > 0 && found[0]!.field.text.length > length) break;
      const start = Math.max(0, to - length);
      const index = read.slice(start, from + length).indexOf(field.text);
      if (index !== -1) found.push({ field, at: from - start - index });
    }
    return found;
  }
  const isNameIn = ({ field: { kind, text }, at }: { field: Field; at: number }, length: number): boolean => {
    if (kind === "name" || kind === "written") return true;
    if (kind === "wording") return false;
    return hasLetters(text.slice(0, at)) ? isSentenceCase(text, at, at + length) : kind === "option";
  };
  for (const text of texts) for (const { text: read, hits } of find(text)) for (const { key, from, to } of hits) {
    const near = `${from > NEAR ? "…" : ""}${read.slice(Math.max(0, from - NEAR), to + NEAR)}${to + NEAR < read.length ? "…" : ""}`;
    const { places, isNumber } = byKey.get(key)!;
    if (!isNumber && !/^\p{Lu}/u.test(read.slice(from))) {
      places.push({ text: near, isName: false });
      continue;
    }
    const start = read.slice(0, from);
    const own = around(read, from, to);
    const name = own.find((one) => isNumber || isNameIn(one, to - from));
    const isInside = isNumber ? !ITEM_NUMBER.test(start) : start.trim() !== "" && !STARTS.test(start.trimEnd());
    const isName = name !== undefined || ((own.length === 0 || own.some(({ field }) => field.kind === "wording")) && isInside);
    // Each place of the same title is the same line.
    places.push({ text: name && name.field.label !== "" ? `${name.field.label}: ${name.field.text}` : near, isName });
  }
  return [...byKey.values()].map(({ word, of, places }) => ({ word, of: [...of], places }));
}

// Equal places are one line with a count. The places that look like a name come first.
export function countedPlaces(places: readonly Place[]): { text: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { text } of [...places.filter(({ isName }) => isName), ...places.filter(({ isName }) => !isName)]) counts.set(text, (counts.get(text) ?? 0) + 1);
  return [...counts].map(([text, count]) => ({ text, count }));
}

const ABOUT_INSURERS = ["insurer", "underwriter", "carrier", "panel"].map((word) => ({ word, of: "a word about insurers" }));

// The matches

// An item with a match. key is that of the decision. removes is the key for InsurerChoice.leave, and it is absent for a sentence of the summary.
// approval has all that the person sees, so a decision to keep it does not count for a new text or a new name. texts has each place of a name or
// an amount, with the words around it.
export type Match = Readonly<{ key: string; removes?: string; approval: string; names: readonly string[]; texts: readonly string[]; source?: FactSource; field?: string; place: string }>;
// By the key of a match: LEAVE, or the approval of what the person keeps.
export const LEAVE = "leave";
export type Decisions = ReadonlyMap<string, string>;
export const decisionOf = ({ key, approval }: Match, decisions: Decisions): "leave" | "keep" | undefined => {
  const decision = decisions.get(key);
  return decision === LEAVE ? "leave" : decision === approval ? "keep" : undefined;
};

const AROUND = 80;
// The parts of a text around the hits. Two hits that stand together are in one part.
function partsOf({ text, hits }: Found): string[] {
  const parts: { from: number; to: number }[] = [];
  for (const { from, to } of hits) {
    const last = parts.at(-1);
    if (last && from - AROUND <= last.to) last.to = Math.max(last.to, to + AROUND);
    else parts.push({ from: Math.max(0, from - AROUND), to: to + AROUND });
  }
  return parts.map(({ from, to }) => `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`);
}

// The texts of a fact, each with the name of its field. A field that insurer.ts can take away alone has its own match.
type FactText = Readonly<{ field: string; text: string }>;
function textsOf(value: unknown, field = ""): FactText[] {
  if (typeof value === "string") return value.trim() === "" ? [] : [{ field, text: value }];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) => textsOf(one, field === "" ? key : `${field}.${key}`));
}
const QUESTION_FIELDS = /^(?:columns\.\d+\.)?(?:help|info|linkText)$/;
// The field that goes alone, or undefined when the whole item goes. Other items need a page, a question, and the scheme.
const ownField = (kind: Fact["kind"], field: string): string | undefined => (kind === "scheme" || kind === "page" ? field.split(".")[0] : kind === "question" && QUESTION_FIELDS.test(field) ? field : undefined);
const FREE_FIELD = /(?:^|\.)(?:help|info|body)$/;
// The reasons, the wordings, the help texts, and the notes. The summary has its own function.
const isFree = ({ kind }: Fact, { field }: FactText): boolean => FREE_FIELD.test(field) || (kind === "note" && field === "text") || (kind === "rule" && /\.parameters\.\d+\.value$/.test(field));

// The places of the words about insurers in the free texts of the document. "Panel B has no capacity for this" names no insurer, and the person
// must see it.
export const insurerWordPlaces = ({ facts: { facts }, insurer }: Pick<InsurerVersion, "facts" | "insurer">, more: readonly string[] = []): WordPlaces[] =>
  // "Panel B has no capacity" has the word at the start of a sentence. So the person must look at each place.
  placesOf({ words: ABOUT_INSURERS }, insurer, [...facts.flatMap((fact) => textsOf(fact.data).filter((text) => isFree(fact, text)).map(({ text }) => text)), ...more]).map((one) => ({ ...one, isWhole: true }));

type Version = Pick<InsurerVersion, "facts" | "origins">;
type Read = (text: string) => readonly Found[];

function matchesIn({ facts: { facts }, origins }: Version, all: SchemeFacts, prefix: string, read: Read, isWanted: (fact: Fact, text: FactText) => boolean = () => true): Match[] {
  return facts.flatMap((fact, index) => {
    if (fact.kind === "insurer") return [];
    const origin = origins[index]!;
    const groups = new Map<string | undefined, { names: Set<string>; texts: string[] }>();
    for (const text of textsOf(fact.data)) {
      // A question has the name of its risk group only when the group goes in. The person then decides one time, on the group.
      if (fact.kind === "question" && text.field === "riskGroup") continue;
      const found = isWanted(fact, text) ? read(text.text) : [];
      if (found.length === 0) continue;
      const field = ownField(fact.kind, text.field);
      const group = groups.get(field) ?? { names: new Set(), texts: [] };
      groups.set(field, group);
      for (const { hits } of found) for (const { name } of hits) group.names.add(name);
      // The words of a rule, and the words of its parts, have the same text.
      for (const part of found.flatMap(partsOf)) if (!group.texts.some((one) => one.includes(part))) group.texts.push(part);
    }
    const { source } = all.facts[origin]!;
    return [...groups].map(([field, { names, texts }]): Match => {
      const removes = field === undefined ? String(origin) : `${origin}:${field}`;
      return { key: `${prefix}:${removes}`, removes, approval: JSON.stringify([[...names], texts]), names: [...names], texts, source, ...(field === undefined ? {} : { field }), place: fact.kind };
    });
  });
}

// The items about an insurer. The items of one question have the same names, so the page puts them in one group.
export const asksIn = ({ asks }: Pick<InsurerVersion, "asks">, all: SchemeFacts): Match[] =>
  asks.map(({ origin, questions, texts }) => {
    const { kind, source } = all.facts[origin]!;
    const names = questions.map((text) => `question ${quoted(text)} about an insurer`);
    return { key: `asked:${origin}`, removes: String(origin), approval: JSON.stringify([names, texts]), names, texts, source, place: kind };
  });

const sentencesIn = ({ sentences }: SchemeSummary, prefix: string, read: Read): Match[] =>
  sentences.flatMap(({ key, part, text }) => {
    const found = read(text);
    if (found.length === 0) return [];
    const names = [...new Set(found.flatMap(({ hits }) => hits.map(({ name }) => name)))];
    const texts = found.flatMap(partsOf);
    // The text is in the key, because the person can change it.
    return [{ key: `${prefix}:sentence:${key}\n${text}`, approval: JSON.stringify([names, texts]), names, texts, place: `Summary, ${PART_TITLE[part]}` }];
  });

// Each item with data of another insurer, or with an id.
export const othersIn = (version: Version, all: SchemeFacts, search: OtherInsurerSearch): Match[] => matchesIn(version, all, "other", search.find);
// The matches before the decisions, and those that only the facts after the decisions have. A new number of a question is no new text.
export function othersNow(before: Version, after: Version, all: SchemeFacts, search: OtherInsurerSearch): Match[] {
  const seen = (match: Match) => `${match.key}\n${match.approval.replace(/\(question \d+\)/g, "")}`;
  const [first, last] = [othersIn(before, all, search), othersIn(after, all, search)];
  const known = new Set(first.map(seen));
  const added = last.filter((match) => !known.has(seen(match)));
  const keys = new Set(added.map(({ key }) => key));
  return [...first.filter(({ key }) => !keys.has(key)), ...added];
}
export const othersInSummary = (summary: SchemeSummary, search: OtherInsurerSearch): Match[] => sentencesIn(summary, "other", search.find);

// An amount with a currency sign or a percent sign, or with its words.
const AMOUNT = /\p{Sc}\s*\d|(?<!\p{L})(?:GBP|EUR|USD)\s*\d|\d\s*(?:\p{Sc}|[%\u2030\uFF05]|(?:per\s?cent|percent|pounds?|GBP|EUR|USD)(?!\p{L}))/giu;
const findAmounts: Read = (given) => {
  const text = cleanText(given);
  const hits = [...text.matchAll(AMOUNT)].map((match) => ({ key: "amount", name: "amount", from: match.index, to: match.index + match[0].length }));
  return hits.length === 0 ? [] : [{ text, hits }];
};
export const amountsIn = (version: Version, all: SchemeFacts): Match[] => matchesIn(version, all, "amount", findAmounts, isFree);
export const amountsInSummary = (summary: SchemeSummary): Match[] => sentencesIn(summary, "amount", findAmounts);

// The sentences with a word on which a rule refers or declines. The file has no warning, so the person decides on each one.
export const WARNED = "a sentence with a warning";
export const warningsIn = ({ sentences }: SchemeSummary): Match[] =>
  sentences.flatMap(({ key, part, text, warnings }) => {
    if (warnings.length === 0) return [];
    const texts = [text, ...warnings.map(warningLine)];
    return [{ key: `warning:sentence:${key}\n${text}`, approval: JSON.stringify([WARNED, texts]), names: [WARNED], texts, place: `Summary, ${PART_TITLE[part]}` }];
  });

// The decisions

// What the decisions take out of the facts. The decisions on the amounts count only when the person wants no rating values.
export const leavesOf = (decisions: Decisions, hasValues: boolean): string[] =>
  [...decisions].flatMap(([key, decision]) => (decision !== LEAVE || key.includes(":sentence:") || (hasValues && key.startsWith("amount:")) ? [] : [key.slice(key.indexOf(":") + 1)])).sort();

// The summary with no text in each sentence that the person leaves out. The document then counts it as removed.
export function withoutSentences(summary: SchemeSummary, matches: readonly Match[], decisions: Decisions): SchemeSummary {
  const isLeft = ({ key, text }: SchemeSummary["sentences"][number]) => matches.some((match) => match.key.endsWith(`:sentence:${key}\n${text}`) && decisionOf(match, decisions) === "leave");
  return summary.sentences.some(isLeft) ? { ...summary, sentences: summary.sentences.map((sentence) => (isLeft(sentence) ? { ...sentence, text: "", warnings: [] } : sentence)) } : summary;
}

// The texts with a match that the person kept, for the last look at the file.
export const keptTexts = (version: Version, summary: SchemeSummary | undefined, search: OtherInsurerSearch, matches: readonly Match[], decisions: Decisions): string[] => {
  const kept = new Set(matches.filter((match) => decisionOf(match, decisions) === "keep").map(({ key }) => key));
  return [
    ...version.facts.facts.flatMap((fact, index) =>
      textsOf(fact.data).flatMap(({ field, text }) => {
        const own = ownField(fact.kind, field);
        return kept.has(`other:${version.origins[index]}${own === undefined ? "" : `:${own}`}`) && search.find(text).length > 0 ? [text] : [];
      }),
    ),
    ...(summary?.sentences ?? []).flatMap(({ key, text }) => (kept.has(`other:sentence:${key}\n${text}`) ? [text] : [])),
  ];
};

// The finished file

// The texts of a Markdown file: one for each paragraph, line of a list, and cell. A quote has one for each paragraph.
export const markdownTexts = (markdown: string): string[] =>
  markdown
    .split(/\n>?\n|\n(?=- |\|)|(?<!\\)\|/)
    .map((text) => text.replace(/^(?:#+|-|>) /, "").replace(/\\?\n> /g, "\n").replace(/\*\*/g, "").replace(/\\([^\p{L}\p{N}\s])/gu, "$1").trim())
    .filter((text) => text !== "" && text !== ">");

// The texts of each part of a Word file: one for each paragraph, and the title.
export function docxTexts(bytes: Uint8Array): string[] {
  return Object.values(unzipSync(bytes)).flatMap((part) =>
    strFromU8(part)
      .split(/<\/w:p>|<\/dc:[a-z]+>/)
      .map((xml) => xml.replace(/<w:br\/>/g, "\n").replace(/<w:tab\/>/g, "\t").replace(/<[^>]*>/g, "").replace(/&(#?\w+);/g, (all, name: string) => SIGNS[name] ?? signOf(name) ?? all).trim())
      .filter((text) => text !== ""),
  );
}

// The texts of each part of an Excel file: the names of the sheets, and each cell with its number or its text. A text that continues in the next
// row is one text again, because the cut can be inside a name.
export function xlsxTexts(bytes: Uint8Array): string[] {
  const plain = (xml: string) => xml.replace(/&(#?\w+);/g, (all, name: string) => SIGNS[name] ?? signOf(name) ?? all).replace(/_x005F_/g, "_");
  return Object.values(unzipSync(bytes)).flatMap((part) => {
    const xml = strFromU8(part);
    const texts = [...xml.matchAll(/<(?:sheet|definedName)[ ][^>]*?name="([^"]*)"/g)].map(([, name]) => plain(name!));
    // The text of a column that goes on in the next row.
    const started = new Map<string, string>();
    for (const [, column, inside] of xml.matchAll(/<c r="([A-Z]+)\d+"[^>]*>(.*?)<\/c>/gs)) {
      const { text, isNext, goesOn } = withoutMarks(plain(inside!.replace(/<[^>]*>/g, "")));
      const whole = `${isNext ? (started.get(column!) ?? "") : ""}${text}`;
      // A text of the source can end with the mark, and then no next part comes.
      if (!isNext && started.has(column!)) texts.push(started.get(column!)!);
      started.delete(column!);
      if (goesOn) started.set(column!, whole);
      else texts.push(whole);
    }
    return [...texts, ...started.values()].map((text) => text.trim()).filter((text) => text !== "");
  });
}

// The signs and labels of the document that stand before and after a text.
const isAlone = (before: string, after: string): boolean => /(?:^|[:;“(=|]|risk group|(?:Add|Set) excess)\s*$/.test(before) && /^\s*(?:$|[:;”()=|]|\. Insurer:)/.test(after);
// A kept text of one word, such as "Quillon", counts only where it stands alone or beside its label. In other places it can be another text.
function withoutKept(text: string, part: string): string {
  const pieces = text.split(part);
  if (wordsIn(cleanText(part)).length > 1) return pieces.join(" ");
  return pieces.reduce((before, after, index) => `${before}${isAlone(before, pieces.slice(index).join(part)) ? " " : part}${after}`);
}

// The names in the texts of a file that no text of kept has. Nobody saw such a name, so the caller makes no file.
export function notShown(search: OtherInsurerSearch, kept: readonly string[], texts: readonly string[]): string[] {
  const flat = (text: string) => text.replace(/\s+/g, " ").trim();
  // A file can cut a text at a line end, and a table cuts it at "|".
  const parts = [...new Set(kept.flatMap((text) => [flat(text), ...text.split(/[\n|]+/).map(flat)]))].filter((text) => search.find(text).length > 0).sort((a, b) => b.length - a.length);
  const names = texts.flatMap((text) => {
    if (search.find(text).length === 0) return [];
    let rest = flat(text);
    for (const part of parts) rest = withoutKept(rest, part);
    const found = search.find(rest);
    // The text of the file can be a part of a text that the person kept.
    return found.length === 0 || kept.some((one) => flat(one).includes(flat(rest))) ? [] : found.flatMap(({ hits }) => hits.map(({ name }) => name));
  });
  return [...new Set(names)];
}
