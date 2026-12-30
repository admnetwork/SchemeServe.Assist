import { IMAGE_MARK, convertMarks } from "../ingest/convert-marks";
import { fileSections } from "../ingest/file-bundle";
import { isCommonWord } from "./common-words";
import { FORM_KINDS } from "./document-forms";
import type { PersonalKind, PersonalValue } from "./find";
import { fold, LETTER, OTHER, type Folded } from "./fold";
import { eachDate, phoneDigits } from "./forms";
import { dateOf, inCaseOf, MadeUpValues, writeCode, writeDate } from "./made-up-values";
import { isTradeWord } from "./trade-words";

// The clean copy of a document (slice 13 Task 43). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Removal of
// personal data", points 3 and 4. Code replaces each value, and no model writes any text.
// - A name goes word by word, with one new word for each old word in the whole document. So "Jane Penworth", "Mrs Penworth",
//   "JANE", and the firm "Penworth & Sons" agree.
// - A value with a fixed form gets a made-up value in the same form (made-up-values.ts).
// - The copy is the original text with edits. No edit holds a line end, and no edit takes the "|" of a table. So line n of
//   the copy is line n of the original, and each part of the original that no edit covers stays as it is.

// lead is the place that text comes from: the first one that is in no longer value. With no lead, it is the first place.
// inLonger counts the places in a longer value, such as "Jane" in "Mrs Jane Penworth".
export type ReviewValue = { key: string; kind: PersonalKind; by: "code" | "model" | "person"; text: string; places: readonly Place[]; lead?: Place; inLonger?: number };
type Place = { start: number; end: number };

// What the person decided for one value. With no action, a date stays, because the rating needs it, and each other value goes.
// kept has the start of each place that stays.
export type Choice = Readonly<{ action?: "replace" | "keep"; typed?: string; kept?: ReadonlySet<number> }>;
export type Choices = ReadonlyMap<string, Choice>;

// key is the value of the edit. It is null for an image, a comment, or a property of the file.
// isTyped: the text comes from the person.
export type Edit = { start: number; end: number; out: string; key: string | null; isTyped?: boolean };

// A word of a name that the copy replaces. value is the first value that has it.
export type NamePart = { word: string; value: string };

export type CleanCopy = {
  text: string;
  // In the order of the text. No two edits overlap.
  edits: readonly Edit[];
  // The new text of each value that the copy replaces.
  newText: ReadonlyMap<string, string>;
  parts: readonly NamePart[];
  // The first letters of each full name that the copy replaces, such as "jp". value is the first value that has them.
  initials: readonly NamePart[];
  // Each last name joined to initials, such as "jpenworth" and "penworthj".
  joined: readonly NamePart[];
  // Each group of values that got the same new text.
  same: readonly (readonly string[])[];
  removed: { images: number; comments: number; properties: boolean };
};

type Token = { start: number; end: number; key: string; from: number; to: number };
export type SourceText = { text: string; folded: Folded; tokens: readonly Token[]; words: ReadonlySet<string>; plain: string; joined: ReadonlySet<string>; removed: Edit[]; counts: CleanCopy["removed"] };

export const isReplaced = ({ kind }: ReviewValue, choice: Choice | undefined): boolean => (choice?.action ?? (kind === "Date" && choice?.typed === undefined ? "keep" : "replace")) === "replace";

// active: the places that the copy replaces. stays: the places whose text stays, also a date with no decision. Each has the
// key of the value. isKept is 1 for each character that the person keeps.
export type Decided = { active: ReadonlyMap<string, readonly Place[]>; stays: ReadonlyMap<string, readonly Place[]>; isKept: Uint8Array };

// Places of two values can overlap. The longer place decides: with "Jane Penworth" kept, the "Jane" in it stays too, and with
// "Jane Penworth" replaced, the "Jane" in it goes too. When two places share only a part, the kept text stays.
export function decide(values: readonly ReviewValue[], choices: Choices): Decided {
  const jobs = values.flatMap((value) => {
    const choice = choices.get(value.key);
    const isOn = isReplaced(value, choice);
    return value.places.map((place) => ({ key: value.key, place, isOn: isOn && choice?.kept?.has(place.start) !== true, isDecision: choice?.action === "keep" || isOn }));
  });
  const isKept = new Uint8Array(jobs.reduce((end, { place }) => Math.max(end, place.end), 0));
  const isGone = new Uint8Array(isKept.length);
  const isAll = (marks: Uint8Array, { start, end }: Place) => !marks.subarray(start, end).includes(0);
  const active = new Map<string, Place[]>(values.map(({ key }) => [key, []]));
  const stays = new Map<string, Place[]>(values.map(({ key }) => [key, []]));
  // For the same place, the kept value comes first.
  jobs.sort((a, b) => b.place.end - b.place.start - (a.place.end - a.place.start) || Number(a.isOn) - Number(b.isOn));
  for (const { key, place, isOn, isDecision } of jobs) {
    if (isOn && !isAll(isKept, place)) {
      active.get(key)!.push(place);
      isGone.fill(1, place.start, place.end);
    } else if (!isOn && isDecision && !isAll(isGone, place)) isKept.fill(1, place.start, place.end);
  }
  const activeSets = new Map([...active].map(([key, places]) => [key, new Set(places)]));
  for (const { key, places } of values) {
    active.set(key, places.filter((place) => activeSets.get(key)!.has(place)));
    stays.set(key, places.filter((place) => !activeSets.get(key)!.has(place) && (isAll(isKept, place) || !isAll(isGone, place))));
  }
  return { active, stays, isKept };
}

// The key does not change when a second search finds more values, so a choice of the person stays.
// others has the values that the list already holds.
export function reviewValues(values: readonly PersonalValue[], source: string, others: readonly ReviewValue[] = []): ReviewValue[] {
  const all = [...values, ...others].flatMap(({ places }) => places).sort((a, b) => a.start - b.start || b.end - a.end);
  const inner = new Set<string>();
  const idOf = ({ start, end }: Place) => `${start}:${end}`;
  let widest: Place = { start: -1, end: -1 };
  for (const place of all) {
    if (place.end > widest.end) widest = place;
    else if (idOf(place) !== idOf(widest)) inner.add(idOf(place));
  }
  return values.map(({ kind, by, text, places }) => {
    const lead = places.find((place) => !inner.has(idOf(place))) ?? places[0]!;
    return { key: `${kind}:${places[0]!.start}:${text}`, kind, by, text: source.slice(lead.start, lead.end), places, lead, inLonger: places.filter((place) => inner.has(idOf(place))).length };
  });
}

export const plainOf = (text: string) => fold(text).text.replace(/[^\p{L}\d]/gu, "");

// The words of a text. An apostrophe between two letters is part of the word, but "'s" at its end is not.
function tokensOf({ text, classes, from, to }: Folded): Token[] {
  const tokens: Token[] = [];
  for (let at = 0; at < text.length; at += 1) {
    if (classes[at] === OTHER) continue;
    let end = at + 1;
    while (end < text.length && (classes[end] !== OTHER || (text[end] === "'" && classes[end - 1] === LETTER && classes[end + 1] === LETTER))) end += 1;
    const next = end;
    if (end - at > 2 && text.slice(end - 2, end) === "'s") end -= 2;
    tokens.push({ start: from[at]!, end: to[end - 1]!, key: text.slice(at, end).replace(/'/g, ""), from: at, to: end });
    at = next - 1;
  }
  return tokens;
}

// The hyphen between two words: "line" when the line ends after it, and "word" for one with no space.
function hyphenBetween(text: string, folded: Folded, one: Token, two: Token): "line" | "word" | null {
  const between = folded.text.slice(one.to, two.from);
  if (between === "-") return "word";
  return /^- +$/.test(between) && /[\r\n]/.test(text.slice(one.end, two.start)) ? "line" : null;
}

// isConverted: a tool made the text from a PDF or a DOCX, so its headings can name the file and its properties.
// isBundle: the text is the transcript of several files. The name of a file can hold a name in a form that no search reads, so
// the copy keeps only its number and its kind.
export function readSource(text: string, isConverted: boolean, isBundle = false): SourceText {
  const folded = fold(text);
  const tokens = tokensOf(folded);
  const words = new Set(tokens.map(({ key }) => key));
  const joined = new Set<string>();
  for (let at = 1; at < tokens.length; at += 1) if (hyphenBetween(text, folded, tokens[at - 1]!, tokens[at]!) === "word") joined.add(tokens[at - 1]!.key + tokens[at]!.key);

  const removed: Edit[] = [];
  const counts = { images: 0, comments: 0, properties: false };
  const isFree = (start: number, end: number) => removed.every((edit) => end <= edit.start || start >= edit.end);
  const take = (start: number, end: number, out: string) => removed.push(...chunksOf(text, start, end).map((chunk, index) => ({ ...chunk, out: index === 0 ? out : "", key: null })));
  for (const { 0: mark, index } of text.matchAll(/<!--[\s\S]*?-->/g)) {
    take(index, index + mark.length, "");
    counts.comments += 1;
  }
  for (const form of [IMAGE_MARK, /<img\b[^>]*>/gi]) {
    for (const { 0: mark, index } of text.matchAll(form)) {
      if (!isFree(index, index + mark.length)) continue;
      take(index, index + mark.length, "[Image left out]");
      counts.images += 1;
    }
  }
  if (isConverted) {
    const lines = text.split("\n");
    let start = 0;
    for (const [index, isMark] of convertMarks(lines).entries()) {
      const line = lines[index]!;
      const end = start + line.length;
      if (isMark && line.trim() !== "" && !/^#+[ \t]+(?:page|contents)/i.test(line)) {
        for (let at = removed.length - 1; at >= 0; at -= 1) if (removed[at]!.start >= start && removed[at]!.end <= end) removed.splice(at, 1);
        take(start, end, "");
        counts.properties = true;
      }
      start = end + 1;
    }
  }
  for (const { number, name, start } of (isBundle && fileSections(text)) || []) {
    const from = text.lastIndexOf(name, text.lastIndexOf("\n", start - 1));
    for (let at = removed.length - 1; at >= 0; at -= 1) if (removed[at]!.end > from && removed[at]!.start < from + name.length) removed.splice(at, 1);
    removed.push({ start: from, end: from + name.length, out: `file-${number}${/\.[a-z\d]{1,5}$/i.exec(name)?.[0].toLowerCase() ?? ""}`, key: null });
  }
  return { text, folded, tokens, words, plain: folded.text.replace(/[^\p{L}\d]/gu, ""), joined, removed, counts };
}

// The parts of a place between the line ends and the "|" of a table, with no space at their edges.
function chunksOf(text: string, start: number, end: number): { start: number; end: number }[] {
  const chunks: { start: number; end: number }[] = [];
  for (const { 0: part, index } of text.slice(start, end).matchAll(/[^\r\n|]+/g)) {
    const bare = part.trim();
    if (bare === "") continue;
    const from = start + index + part.indexOf(bare);
    chunks.push({ start: from, end: from + bare.length });
  }
  return chunks;
}

const wordSet = (words: string) => new Set(words.split(" "));
export const TITLES: ReadonlySet<string> = wordSet("mr mrs miss ms mx dr sir dame lord lady prof professor rev reverend captain capt");
const PARTICLES = wordSet("van von der den de del della di da dos du la le al el bin ibn st ter ten");
const SMALL = wordSet("a an and the of or at in on by to for from with near next between as is");
const NAME_ENDS = wordSet("jr sr jnr snr junior senior ii iii");
const LEGAL = wordSet("ltd limited plc llp llc inc cic cio lp co company");
const FIRM = wordSet(
  "group holding holdings partners partnership trading services service son sons daughter daughters bro bros brothers sister sisters family associates association society club trust council insurance insurers mutual bank uk gb " +
    "cafe catering cleaning consulting electrical engineering estates foods joinery motors plumbing property properties repairs restaurant roofing safety security solutions systems transport travel",
);
const ADDRESS = wordSet(
  "street st road rd lane ln avenue ave close drive way court ct crescent terrace row yard gardens garden grove rise walk view mews quay square place park hill green house cottage cottages farm flat floor unit " +
    "suite room block building buildings estate industrial business centre ground lower upper north south east west great united kingdom uk england wales scotland northern ireland",
);

// A name goes word by word. Each other value goes as a whole.
const BY_WORD: ReadonlySet<PersonalKind> = new Set(["Person", "Company", "Address"]);
const HAS_FORM: ReadonlySet<PersonalKind> = new Set(FORM_KINDS);

type Role = "keep" | "map" | "initial" | "number" | "reference";
// pieces has more than one part when marks stand inside the word, such as "J**ane". main is the piece that gets the new text.
type Unit = { start: number; end: number; key: string; raw: string; role: Role; pieces: readonly Place[]; main: number };

const MARKS = /^(?:[*_`~\\[]|<\/?[a-z][^<>]{0,300}>)+$/i;
// "J**ane" is one word. "Jane**Penworth" and "jane\_penworth" are two.
const isBroken = (text: string, one: Token, two: Token) => {
  const between = text.slice(one.end, two.start);
  return MARKS.test(between) && between.replace(/\\/g, "") !== "_" && !(/\p{Ll}$/u.test(text.slice(one.start, one.end)) && /^\p{Lu}/u.test(text.slice(two.start, two.end)));
};
// True when the mark at a place ends a pair, such as the second "**" of "**Jane Pen**worth".
function endsPair(text: string, start: number, end: number): boolean {
  const mark = text.slice(start, end);
  if (mark.startsWith("<")) return mark.startsWith("</");
  const before = text.slice(text.lastIndexOf("\n", start - 1) + 1, start).replace(/^\s*[*-] /, "");
  return before.split(mark).length % 2 === 0;
}

function firstTokenAt(tokens: readonly Token[], start: number): number {
  let low = 0;
  let high = tokens.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (tokens[middle]!.end <= start) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The words of a place, with a word that a line end breaks as one word, and what the copy does with each one.
// isForced: each word is a normal word of a firm or an address, so code replaces them all here, and only here.
function unitsOf(source: SourceText, place: { start: number; end: number }, kind: PersonalKind): { units: Unit[]; isForced: boolean } {
  const { text, folded, tokens, words, joined } = source;
  const units: Unit[] = [];
  for (let at = firstTokenAt(tokens, place.start); at < tokens.length && tokens[at]!.start < place.end; at += 1) {
    const one = tokens[at]!;
    const two = tokens[at + 1];
    let [end, key] = [one.end, one.key];
    if (two !== undefined && two.end <= place.end && hyphenBetween(text, folded, one, two) === "line") {
      const whole = one.key + two.key;
      // "Made-Up" at another place says that the hyphen belongs to the name.
      if (words.has(whole) || !joined.has(whole)) {
        [end, key] = [two.end, whole];
        at += 1;
      }
    }
    const pieces: Place[] = [{ start: one.start, end }];
    for (let next = tokens[at + 1]; next !== undefined && next.end <= place.end && isBroken(text, tokens[at]!, next); next = tokens[at + 1]) {
      pieces.push({ start: next.start, end: next.end });
      key += next.key;
      end = next.end;
      at += 1;
    }
    // The new text goes to the side of the mark that keeps the pair of marks around it.
    const main = pieces.length > 1 && !endsPair(text, pieces[0]!.end, pieces[1]!.start) ? 1 : 0;
    units.push({ start: one.start, end, key, raw: pieces.map((piece) => text.slice(piece.start, piece.end)).join(""), role: "map", pieces, main });
  }
  let isForced = false;
  if (kind === "Person") {
    const names = units.filter(({ key }) => !TITLES.has(key) && !SMALL.has(key) && !NAME_ENDS.has(key));
    for (const unit of units) {
      if (!names.includes(unit)) unit.role = "keep";
      else if (PARTICLES.has(unit.key) && unit !== names.at(-1) && (unit !== names[0] || unit.raw === unit.raw.toLowerCase())) unit.role = "keep";
      else if (unit.key.length === 1 && names.length > 0) unit.role = "initial";
      else if (/\d/.test(unit.key)) unit.role = "reference";
    }
    // "Lord" alone is the name.
    if (names.length === 0) units.at(-1)!.role = "map";
  } else if (kind === "Company" || kind === "Address") {
    for (const unit of units) {
      const { key, raw } = unit;
      if (kind === "Company" && key.length === 1 && raw !== key) unit.role = "initial";
      else if (SMALL.has(key) || LEGAL.has(key) || (kind === "Company" ? FIRM.has(key) || isTradeWord(key) : ADDRESS.has(key) || /^\d+(?:st|nd|rd|th)$/.test(key))) unit.role = "keep";
      else if (/^\d+[a-z]?$/.test(key) && kind === "Address") unit.role = "number";
      else if (/\d/.test(key)) unit.role = "reference";
      else if (key.length === 1) unit.role = kind === "Company" ? "initial" : "keep";
    }
    if (units.every(({ role }) => role === "keep" || role === "number")) {
      const normal = units.filter(({ key, role }) => role === "keep" && !SMALL.has(key) && !LEGAL.has(key) && key.length > 1);
      // "Quality Roofing" keeps the trade. "Roofing Services" has no other word, so both go.
      const other = normal.filter(({ key }) => !FIRM.has(key) && !ADDRESS.has(key));
      for (const unit of other.length > 0 ? other : normal) [unit.role, isForced] = ["map", true];
    }
  }
  return { units, isForced };
}

// The same value has the same key in each writing.
function codeKey(kind: PersonalKind, text: string): string {
  const plain = plainOf(text);
  if (kind === "Phone") return `Phone:${phoneDigits(text) ?? plain}`;
  if (kind === "Website") return `Website:${plain.replace(/^https?/, "").replace(/^www/, "")}`;
  if (kind === "Date" || kind === "Date of birth") return `Date:${dateOf(text) ?? plain}`;
  return `${kind}:${plain}`;
}

const cleanTyped = (typed: string | undefined): string | undefined => typed?.replace(/[\r\n|]+/g, " ").trim() || undefined;

export function cleanCopy(source: SourceText, values: readonly ReviewValue[], choices: Choices, seed: number): CleanCopy {
  const { text } = source;
  const { active, isKept } = decide(values, choices);
  const work = values.map((value) => {
    const choice = choices.get(value.key);
    // The words of a "Person" can also come from another kind, such as a user name.
    const kind: PersonalKind = value.kind === "Other" && !/[\s\d]/.test(value.text) ? "Person" : value.kind;
    return { value, kind, places: active.get(value.key)!, typed: cleanTyped(choice?.typed), first: unitsOf(source, value.lead ?? value.places[0]!, kind) };
  });
  type Work = (typeof work)[number];

  // The words that the copy replaces. A new name must not have one of them in it.
  const parts = new Map<string, string>();
  for (const { value, kind, places } of work) {
    if (!BY_WORD.has(kind)) continue;
    for (const place of places) {
      const { units, isForced } = unitsOf(source, place, kind);
      if (isForced) continue;
      for (const { key, role, pieces } of units) {
        if (role === "map" && !parts.has(key)) parts.set(key, value.key);
        if (role === "keep" || pieces.length === 1) continue;
        // "ASHA*PATEL*" can be two names. A short piece in small letters, such as the "ane" of "J**ane**", is no name.
        for (const piece of pieces) {
          const word = text.slice(piece.start, piece.end);
          const plain = plainOf(word);
          if (/^\p{L}{2,}$/u.test(plain) && (plain.length > 3 || /^\p{Lu}/u.test(word)) && !parts.has(plain)) parts.set(plain, value.key);
        }
      }
    }
  }
  const longParts = [...parts.keys()].filter((part) => part.length > 3);
  const makeUp = new MadeUpValues(
    { word: (plain) => source.words.has(plain) || longParts.some((part) => plain.includes(part)), code: (plain) => source.plain.includes(plain) },
    seed,
  );

  // The new words that the person typed for the same number of words. They go to each other value with these words.
  const words = new Map<string, string>();
  const typedWords = new Set<string>();
  const whole = new Map<string, string>();
  for (const { value, kind, typed, first } of work) {
    if (typed === undefined) continue;
    const folded = fold(typed);
    const typedTokens = tokensOf(folded);
    const { units } = first;
    const pairs = units.map((unit, index) => ({ unit, token: typedTokens[index] }));
    const isAligned =
      BY_WORD.has(kind) &&
      !first.isForced &&
      typedTokens.length === units.length &&
      pairs.every(({ unit, token }) => (unit.role === "map" ? token!.key.length > 1 && (words.get(unit.key) ?? typed.slice(token!.start, token!.end)) === typed.slice(token!.start, token!.end) : token!.key === unit.key));
    if (!isAligned) whole.set(value.key, typed);
    else for (const { unit, token } of pairs) if (unit.role === "map") {
        words.set(unit.key, typed.slice(token!.start, token!.end));
        typedWords.add(unit.key);
      }
  }

  // The last names and the words of firms, so that "Penworths" is the plural of "Penworth". A last name of a full name, such
  // as "Tom Roberts", is no plural.
  const families = new Set<string>();
  const fullNames = new Set<string>();
  for (const { kind, first } of work) {
    const mapped = first.units.filter(({ role }) => role === "map" || role === "initial");
    const last = mapped.at(-1)?.key;
    if (last === undefined) continue;
    if (kind === "Company") mapped.forEach(({ key }) => families.add(key));
    else if (kind === "Person" && (mapped.length > 1 || first.units.some(({ key }) => TITLES.has(key)))) {
      families.add(last);
      fullNames.add(last);
    }
  }
  const singleOf = (key: string) => (fullNames.has(key) ? undefined : [/es$/, /s$/].map((end) => key.replace(end, "")).find((one) => one !== key && one.length > 1 && families.has(one)));
  const pluralOf = (name: string) => `${name}${/(?:[sxz]|ch|sh)$/i.test(name) ? "es" : "s"}`;

  // The new words that Assist makes: full names first, because they show which word is the first name. A value that the
  // person added comes last, so that it does not change the names that the person saw.
  const names: { first: string; last: string; made: string }[] = [];
  const assign = (one: Work) => {
    const units = one.first.units.filter(({ role }) => role === "map" || role === "initial");
    const hasTitle = one.first.units.some(({ key }) => TITLES.has(key));
    for (const [index, { key, role }] of units.entries()) {
      if (role !== "map" || words.has(key) || singleOf(key) !== undefined) continue;
      const isFirst = one.kind === "Person" && (index < units.length - 1 || (units.length === 1 && !hasTitle));
      words.set(key, isFirst ? makeUp.firstName(key[0]!) : makeUp.surname());
    }
    if (one.kind === "Person" && units.length > 1 && units[0]!.role === "map") names.push({ first: units[0]!.key, last: units.at(-1)!.key, made: words.get(units[0]!.key)! });
  };
  const byWord = work.filter(({ kind, first }) => BY_WORD.has(kind) && !first.isForced);
  const isFull = ({ kind, first }: Work) => kind === "Person" && first.units.filter(({ role }) => role === "map").length > 1;
  const found = byWord.filter(({ value }) => value.by !== "person");
  for (const group of [found.filter(isFull), found.filter((one) => !isFull(one)), byWord.filter(({ value }) => value.by === "person")]) group.forEach(assign);
  const newWord = (key: string): string => {
    const single = singleOf(key);
    if (!words.has(key)) words.set(key, single === undefined ? makeUp.surname() : pluralOf(newWord(single)));
    if (single !== undefined && typedWords.has(single)) typedWords.add(key);
    return words.get(key)!;
  };
  const forced = new Map<string, string>();
  const forcedWord = (key: string) => {
    if (!forced.has(key)) forced.set(key, makeUp.surname());
    return forced.get(key)!;
  };

  // An initial follows the new first name. Two letters beside one last name stay apart.
  const initials = new Map<string, string>();
  const initial = (letter: string, last: string) => {
    const id = `${letter}|${last}`;
    if (!initials.has(id)) {
      const used = new Set([...initials].filter(([other]) => other.endsWith(`|${last}`)).map(([, made]) => made));
      const name = names.find((one) => one.first[0] === letter && one.last === last) ?? (last === "" ? names.find((one) => one.first[0] === letter) : undefined);
      const free = [...(name === undefined ? [] : [name.made[0]!.toUpperCase()]), ..."QZXVWYKJUABCDEFGHILMNOPRST"].filter((made) => !used.has(made));
      initials.set(id, free.find((made) => made.toLowerCase() !== letter || made === name?.made[0]) ?? free[0] ?? "Q");
    }
    return initials.get(id)!;
  };

  const numbers = new Map<string, string>();
  const newNumber = (key: string) => {
    const digits = /^\d+/.exec(key)?.[0];
    if (!numbers.has(digits!)) {
      const used = new Set(numbers.values());
      let next = digits!.length === 1 ? 1 : 10 ** (Math.min(digits!.length, 6) - 1);
      while (used.has(String(next)) || String(next) === digits) next += 1;
      numbers.set(digits!, String(next));
    }
    return numbers.get(digits!)!;
  };
  const codes = new Map<string, string>();
  const memo = (key: string, make: () => string) => {
    if (!codes.has(key)) codes.set(key, make());
    return codes.get(key)!;
  };
  // Each date of the original, in each writing. A moved date must not be one of them, because code then could not put it back.
  const oldDates = new Set<string | undefined>();
  eachDate(source.folded, ({ start, end }) => {
    oldDates.add(dateOf(text.slice(start, end)));
    return false;
  });

  // The new text of a value that goes as a whole, in the writing of one place.
  const wholeText = ({ value, kind }: Work, original: string): string => {
    const typed = whole.get(value.key);
    if (typed !== undefined) return typed;
    const key = codeKey(kind, value.places.length > 0 && !HAS_FORM.has(kind) ? value.text : original);
    if (kind === "Date" || kind === "Date of birth") {
      const date = dateOf(original);
      const moved = date === undefined ? "" : memo(key, () => makeUp.birthDate(date, (one) => oldDates.has(one)));
      return moved === "" ? memo(`${key}:label`, () => makeUp.label("Removed date")) : writeDate(moved, original);
    }
    if (HAS_FORM.has(kind)) return writeCode(kind, memo(key, () => makeUp.code(kind, /^(?:0|\+44)7/.test(phoneDigits(original) ?? ""))), original);
    const isReference = /\d/.test(value.text) && value.text.trim().split(/\s+/).length < 4;
    return memo(key, () => (isReference ? makeUp.reference(value.text.replace(/\s+/g, " ")) : makeUp.label("Removed detail")));
  };

  const edits: Edit[] = [...source.removed];
  const owned = new Uint8Array(text.length);
  for (const { start, end } of edits) owned.fill(1, start, end);
  // No edit goes into a text that the person keeps.
  for (let at = isKept.indexOf(1); at !== -1; at = isKept.indexOf(1, at + 1)) owned[at] = 1;
  const jobs = work.flatMap((one) => one.places.map((place) => ({ one, place, isWhole: whole.has(one.value.key) || !BY_WORD.has(one.kind) })));
  const size = ({ place }: (typeof jobs)[number]) => place.end - place.start;
  // A new text of the person first. Then each value that goes as a whole. A name goes word by word around them, so the
  // postcode of an address has the same new value as the postcode alone. In each group, the longest place comes first.
  const rank = ({ one, isWhole }: (typeof jobs)[number]) => (whole.has(one.value.key) ? 0 : isWhole ? 1 : 2);
  jobs.sort((a, b) => rank(a) - rank(b) || size(b) - size(a) || a.place.start - b.place.start);

  // Put one text at the first free part of a place, and nothing at the other parts.
  const put = (start: number, end: number, out: string, key: string, isTyped: boolean) => {
    let rest = out;
    for (let at = start; at < end; at += 1) {
      if (owned[at] === 1) continue;
      let stop = at;
      while (stop < end && owned[stop] === 0) stop += 1;
      for (const chunk of chunksOf(text, at, stop)) {
        if (!/[\p{L}\d]/u.test(text.slice(chunk.start, chunk.end))) continue;
        edits.push({ ...chunk, out: rest, key, isTyped });
        rest = "";
      }
      owned.fill(1, at, stop);
      at = stop;
    }
  };
  for (const { one, place, isWhole } of jobs) {
    const { value, kind } = one;
    const { units, isForced } = unitsOf(source, place, kind);
    if (isWhole) {
      // The title of a person stays before a new text that has no title.
      const typed = whole.get(value.key);
      const name = kind === "Person" && typed !== undefined && !TITLES.has(tokensOf(fold(typed))[0]?.key ?? "") ? units.find(({ role }) => role !== "keep") : undefined;
      const start = name?.start ?? place.start;
      put(start, place.end, wholeText(one, text.slice(start, place.end).replace(/[\s|]+/g, " ")), value.key, typed !== undefined);
      continue;
    }
    const last = units.filter(({ role }) => role === "map").at(-1)?.key ?? "";
    for (const { start, end, key, raw, role, pieces, main } of units) {
      if (owned.subarray(start, end).includes(1)) continue;
      let out: string;
      if (role === "map") out = inCaseOf(raw, isForced ? forcedWord(key) : newWord(key));
      else if (role === "initial") out = inCaseOf(raw, initial(key, last));
      else if (role === "number") out = newNumber(key) + raw.replace(/\d/g, "");
      else if (role === "reference") out = memo(`word:${key}`, () => makeUp.reference(key.toUpperCase()));
      // The last name of a person can also be a normal word of a firm or an address.
      else if (kind !== "Person" && parts.has(key) && !SMALL.has(key) && !LEGAL.has(key)) out = inCaseOf(raw, newWord(key));
      else continue;
      for (const [index, piece] of pieces.entries()) put(piece.start, piece.end, index === main ? out : "", value.key, typedWords.has(key));
    }
  }
  edits.sort((a, b) => a.start - b.start);
  const letters = new Map<string, string>();
  const joined = new Map<string, string>();
  for (const { value, kind, places, first } of work) {
    const full = first.units.filter(({ role }) => role === "map" || role === "initial").map(({ key }) => key[0]!);
    if (kind !== "Person" || places.length === 0 || full.length < 2) continue;
    for (const text of [full.join(""), full[0]! + full.at(-1)!]) if (!letters.has(text)) letters.set(text, value.key);
    const last = first.units.filter(({ role }) => role === "map").at(-1)?.key;
    if (last === undefined || last.length < 2) continue;
    for (const before of [full[0]!, full.slice(0, -1).join("")]) for (const text of [before + last, last + before]) if (!joined.has(text)) joined.set(text, value.key);
  }
  // An empty edit at the start of a line, or after a space, also takes the space after it.
  for (const [index, edit] of edits.entries()) {
    if (edit.out !== "" || edit.key === null || text[edit.end] !== " " || (edits[index + 1]?.start ?? Infinity) <= edit.end) continue;
    if (/[ \r\n]/.test(text[edit.start - 1] ?? "\n") && text[edit.start - 1] !== "\n") edit.end += 1;
  }

  const newText = new Map<string, string>();
  for (const { value, places } of work) {
    if (places.length === 0) continue;
    const { start, end } = places.find((place) => place === value.lead) ?? places[0]!;
    newText.set(value.key, applyEdits(text, edits, start, end).replace(/[\s|]+/g, " ").trim());
  }
  return { text: applyEdits(text, edits, 0, text.length), edits, newText, parts: [...parts].map(([word, value]) => ({ word, value })),
    initials: [...letters].map(([word, value]) => ({ word, value })), joined: [...joined].map(([word, value]) => ({ word, value })), same: sameNewText(work, newText, choices), removed: source.counts };
}

// Two values can get the same new text only when the person typed one of them.
function sameNewText(work: readonly { value: ReviewValue }[], newText: ReadonlyMap<string, string>, choices: Choices): string[][] {
  const bare = (value: string) => plainOf(value.replace(/^(?:(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)\b\.? ?)+/i, ""));
  const groups = new Map<string, { key: string; original: string; isTyped: boolean }[]>();
  for (const { value } of work) {
    const made = newText.get(value.key);
    if (made === undefined) continue;
    const plain = bare(made);
    groups.set(plain, [...(groups.get(plain) ?? []), { key: value.key, original: bare(value.text), isTyped: cleanTyped(choices.get(value.key)?.typed) !== undefined }]);
  }
  return [...groups.values()].filter((group) => group.some(({ isTyped }) => isTyped) && new Set(group.map(({ original }) => original)).size > 1).map((group) => group.map(({ key }) => key));
}

// The first edit that ends after a place of the original.
function firstEditAt(edits: readonly Edit[], start: number): number {
  let low = 0;
  let high = edits.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (edits[middle]!.end <= start) low = middle + 1;
    else high = middle;
  }
  return low;
}

export type Piece = { text: string; original: string; key: string | null | undefined };

// The pieces of a part of the original, each with its text in the copy. key is undefined for a piece with no edit.
export function piecesOf(text: string, edits: readonly Edit[], start: number, end: number): Piece[] {
  const pieces: Piece[] = [];
  let at = start;
  for (let index = firstEditAt(edits, start); index < edits.length && edits[index]!.start < end; index += 1) {
    const edit = edits[index]!;
    if (edit.start > at) pieces.push({ text: text.slice(at, edit.start), original: text.slice(at, edit.start), key: undefined });
    pieces.push({ text: edit.out, original: text.slice(Math.max(at, edit.start), Math.min(end, edit.end)), key: edit.key });
    at = edit.end;
  }
  if (at < end) pieces.push({ text: text.slice(at, end), original: text.slice(at, end), key: undefined });
  return pieces;
}

const applyEdits = (text: string, edits: readonly Edit[], start: number, end: number) => piecesOf(text, edits, start, end).map((piece) => piece.text).join("");

// The value that the person adds at one place, such as a leftover. The place covers whole words.
export function valueAt(source: SourceText, kind: PersonalKind, start: number, end: number): ReviewValue {
  const covered: Token[] = [];
  for (let at = firstTokenAt(source.tokens, start); at < source.tokens.length && source.tokens[at]!.start < end; at += 1) covered.push(source.tokens[at]!);
  const place = { start: Math.min(start, covered[0]?.start ?? start), end: Math.max(end, covered.at(-1)?.end ?? end) };
  const text = source.text.slice(place.start, place.end);
  return { key: `person:${kind}:${place.start}:${text}`, kind, by: "person", text, places: [place] };
}

export const isWordOfText = (key: string): boolean => key.length < 4 || isCommonWord(key);
