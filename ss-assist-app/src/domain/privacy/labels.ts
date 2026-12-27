import { afterEscape, DIGIT, fold, LETTER, OTHER, type Folded } from "./fold";
import { emailId, findDates, findForms, phoneDigits, readDate } from "./forms";
import { isJson, mapJson } from "./json-text";
import { LABEL_KINDS, type KnownValue, type LabelKind } from "./known-values";

// The labels in place of personal data, such as [Client name 1], and their return (slice 13 Task 12).
// Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Hide personal data". The labels are in page memory only. Nothing here
// writes to storage, to a log, or to a usage event.
//
// The rule for a short or a common name: a value that is a common word or has two letters, such as "May" or "Li", counts only
// where the text writes it as a name. That is: with a capital letter, after a title such as "Mrs", or as the whole text. A month
// beside a day or a year stays. One letter alone never counts. Each other value counts in each letter case. The reason: a hidden
// "may" in each sentence makes the text useless, and a name with a capital letter is the usual form. In doubt, code hides.

// The rule for a name that two people share. The full name of a person always wins over a short form of another person, such as
// "Anna Testley" beside "Anna Maria Testley". A short form that two people have, such as "J Mockley" for John and Jane, gets a
// label of its own. That label brings back the text as written. A form with an initial always gets such a label, because a person
// of a later case can have the same initial. Another short form that only one person has gets the label of that person. So a
// label never brings back the name of another person of the case.

// The rule for the author of a note: the author field of a tool result always gets a label. In another text only the full name counts,
// and not one common word such as "Mark". When a client or a contact has the same name, the text gets the label of that person.
const AUTHOR_KIND: LabelKind = "Note author";

type Entry = { kind: LabelKind; text: string; id: string; rule: KnownValue["rule"]; number?: number };
// single: the value is one word. It then does not match two words, such as "in form" for "Inform".
// own: the values with this text as their full text. short: the values with this text as another writing.
// turned: the last name is first in each writing that ends here. initial: a writing that ends here has an initial.
type End = { own: Set<Entry>; short: Set<Entry>; rule: KnownValue["rule"]; single: boolean; turned: boolean; initial: boolean; weight: number };
type Node = { next: Map<number, Node>; end?: End };

const QUOTED = "Quoted text" satisfies LabelKind;

// form: "name" is the full name of a person, and "short" is another writing of a value.
type Span = { start: number; end: number; weight?: number; form?: "name" | "short"; entry?: Entry; kind?: LabelKind; id?: string };

// text is the reply for the conversation. show is the same text for the page.
export type Restored = { text: string; show: string };

export type LabelReader = {
  // The text that is complete so far. A part of a label waits for the next chunk.
  push(chunk: string): Restored;
  end(): Restored;
};

export type Labels = {
  // It changes when an earlier text can hide in another way, because code knows more values.
  readonly revision: number;
  know(values: readonly KnownValue[]): void;
  // Put labels in a plain text.
  hide(text: string): string;
  // The same for a text that can hold JSON, such as a tool result. The JSON stays correct.
  hideData(text: string): string;
  // The place where the text ends inside a known value, such as "Priya Exampl", or the length of the text.
  unfinishedAt(text: string): number;
  restore(text: string): string;
  // The reader of one streamed reply. show gives the form of a real value for the page.
  reader(show: (value: string) => string): LabelReader;
  // unknown is true when the arguments hold a label that code did not give. A tool must not run with it.
  restoreArguments(json: string): { text: string; unknown: boolean };
  clear(): void;
};

const kindForm = (kinds: readonly string[]) => kinds.map((kind) => kind.replaceAll(" ", "[\\s_-]{0,3}")).join("|");
const CLIENT_KINDS = LABEL_KINDS.filter((kind) => kind.startsWith("Client "));
// A label with its brackets, in any letter case and with other spaces.
const BRACKETS = `\\\\?\\[\\s{0,3}(${kindForm(LABEL_KINDS)})[\\s_-]{0,3}(\\d{1,6})\\s{0,3}\\\\?\\]`;
// A label with no brackets. Only the client kinds: "Address 1" and "Email 1" are normal texts of a scheme.
const BARE = `(?<![a-z0-9_[])(${CLIENT_KINDS.map((kind) => kind.replaceAll(" ", "[\\s_-]{1,3}")).join("|")})[\\s_-]{1,3}(\\d{1,6})(?![a-z0-9])`;
const LOOKS_LIKE_LABEL = new RegExp(BRACKETS, "gi");
const NO_BRACKETS = new RegExp(BARE, "gi");
const ANY_LABEL = new RegExp(`${BRACKETS}|${BARE}`, "gi");

// The start of a label with other text after its number, such as "[Client name 1, 2]" and "Client name 1s".
const LABEL_START = new RegExp(
  `\\[\\s{0,3}(${kindForm(LABEL_KINDS)})[\\s_-]{0,3}(\\d{1,6})|(?<![a-z0-9])(${kindForm(LABEL_KINDS.filter((kind) => /^(?:Client|Contact|Quoted) /.test(kind)))})[\\s_-]{0,3}(\\d{1,6})`,
  "gi",
);

const labelKey = (kind: string, number: string | number) => `${kind.toLowerCase().replace(/[\s_-]+/g, "")} ${Number(number)}`;

const TITLE_BEFORE = /(?:^|[^a-z0-9])(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)[. ]{1,2}$/;
const MONTH = /^(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/;
const DAY_BEFORE = /(?:^|[^a-z0-9])(?:[12]?\d|3[01])(?:st|nd|rd|th)?[- ,./]{0,2}(?:of )?$/;
const DATE_AFTER = /^[- ,./']{0,2}(?:(?:19|20)\d\d(?!\d)|(?:[12]?\d|3[01])(?:st|nd|rd|th)?(?![a-z0-9])(?! ?[a-z]))/;

// The marks that can stand between the words of each value, and the most of them. A known value adds its own marks.
const GAP: readonly number[] = [..." '-.,/()&+_\\@"].map((mark) => mark.charCodeAt(0));
const NARROW = new Set([..."'-"].map((mark) => mark.charCodeAt(0)));
const MAX_GAP = 6;
// The most letters and digits of a value that the search reads from each word of a text.
const MAX_WALK = 300;
const SMALL_S = 115;
const BACKSLASH = 92;

const keyOf = ({ text, classes }: Folded) => [...Array(text.length).keys()].filter((at) => classes[at] !== OTHER).map((at) => text[at]).join("");
const sizeOf = (text: string) => text.match(/[\p{L}\d]/gu)?.length ?? 0;
// The words of a name or an address with one space between them. So "Ann Amos" and "Anna Mos" are two values.
const wordsKey = (text: string) => fold(text).text.replace(/'/g, "").replaceAll("&", " and ").replace(/[^\p{L}\d]+/gu, " ").trim();
const isFullName = ({ kind, id }: Entry) => /^(?:Client|Contact) name$/.test(kind) && !id.startsWith("shared:");
// The names of a last-name-first writing are in one line and in one sentence. An initial can have a point.
const BREAK = /[\r\n\t;:|\\!?/]|(?<=[\p{L}\d]{2})\./u;
// "Flat 2.5% load" and "Flat 2,500 excess" are not the address "Flat 2".
const RATE_AFTER = /^(?:\.\d|,\d{3}(?!\d)| ?(?:%|per ?cent))/;
// The marks at the start and the end of a text.
const marksOf = (text: string): [string, string] => [/^[^\p{L}\p{M}\d]*/u.exec(text)?.[0] ?? "", /[^\p{L}\p{M}\d]*$/u.exec(text)?.[0] ?? ""];
const oneSpace = (text: string) => text.replace(/\s+/g, " ").trim();

function idOf(kind: LabelKind, text: string, key: string): string {
  if (/email$/i.test(kind)) return emailId(text);
  if (/phone$/i.test(kind)) return `phone:${phoneDigits(text) ?? key}`;
  if (/birth$/i.test(kind)) return `date:${readDate(text) ?? key}`;
  if (/postcode$/i.test(kind)) return key;
  return `text:${wordsKey(text)}`;
}

// The digits of a phone number as a person can write them.
function phoneWritings(digits: string): string[] {
  if (!digits.startsWith("0")) return [digits];
  const rest = digits.slice(1);
  return [digits, `44${rest}`, `440${rest}`, `0044${rest}`, `00440${rest}`, ...(rest.length >= 9 ? [rest] : [])];
}

// Each word with a capital letter.
const asName = (text: string) => text.replace(/(?<![\p{L}\d'])\p{Ll}/gu, (letter) => letter.toUpperCase());

export function createLabels(): Labels {
  let root: Node = { next: new Map() };
  // The value of each label, by its id and by its label.
  let entries = new Map<string, Entry>();
  let given = new Map<string, Entry>();
  let counts = new Map<LabelKind, number>();
  let dates = new Set<string>();
  // The labels that a text of the conversation holds as normal words with no brackets. They stay as text.
  let words = new Set<string>();
  // The starts of labels that the conversation holds as normal words. A tool argument can hold them.
  let said = new Set<string>();
  let marks = new Set(GAP);
  // The values that are too long for the search from each word, by their letters and digits.
  let longs = new Map<string, Entry>();
  // The authors of the notes, by the name as the author field has it.
  let authors = new Map<string, Entry>();
  let revision = 0;

  function write(text: string, entry: Entry, rule: KnownValue["rule"], form: "own" | "short" | "turned" = "own", initial = false) {
    const folded = fold(text);
    const key = keyOf(folded);
    if (key.length < 2) return;
    if (key.length > MAX_WALK) {
      if (!longs.has(key)) revision += 1;
      longs.set(key, longs.get(key) ?? entry);
      return;
    }
    for (let at = 0; at < folded.text.length; at += 1) if (folded.classes[at] === OTHER) marks.add(folded.text.charCodeAt(at));
    let node = root;
    for (let at = 0; at < key.length; at += 1) {
      const code = key.charCodeAt(at);
      let next = node.next.get(code);
      if (!next) node.next.set(code, (next = { next: new Map() }));
      node = next;
    }
    node.end ??= { own: new Set(), short: new Set(), rule, single: true, turned: true, initial: false, weight: key.length };
    const { end } = node;
    const before = `${end.own.size} ${end.short.size} ${end.rule} ${end.single} ${end.turned} ${end.initial}`;
    (form === "own" ? end.own : end.short).add(entry);
    if (rule === "always") end.rule = rule;
    if (/[^\p{L}'-]/u.test(folded.text.trim())) end.single = false;
    if (form !== "turned") end.turned = false;
    if (initial) end.initial = true;
    if (before !== `${end.own.size} ${end.short.size} ${end.rule} ${end.single} ${end.turned} ${end.initial}`) revision += 1;
  }

  // The value that a text means. A text that two values share, or that has an initial, gives a value of its own, with the text
  // as written.
  function entryOf({ own, short, rule, initial }: End, written: string): Entry {
    const people = new Set([...own].filter(({ kind }) => kind !== AUTHOR_KIND));
    const values = people.size > 0 ? people : short.size > 0 ? short : own;
    const [first] = values;
    // A form with an initial can be another person than the client: it gets a label of its own, also when it is the name of an author.
    if (values.size === 1 && (people.size > 0 || short.size === 0 || !initial)) return first;
    const text = rule === "name" ? asName(oneSpace(written)) : oneSpace(written);
    const id = `shared:${wordsKey(written)}`;
    let entry = entries.get(id);
    if (!entry) {
      const kinds = [...values].map(({ kind }) => kind);
      const kind = kinds.find((one) => one.startsWith("Contact")) ?? kinds[0];
      entries.set(id, (entry = { kind, text, id, rule }));
    }
    return entry;
  }

  function know(values: readonly KnownValue[]) {
    for (const { kind, text, also = [], asName: names = [], turned = [], rule } of values) {
      if (kind === AUTHOR_KIND) {
        if (authors.has(text)) continue;
        const author: Entry = { kind, text, id: `author:${text}`, rule };
        authors.set(text, author);
        revision += 1;
        if (rule === "always" || /\S\s+\S/.test(text)) write(text, author, rule);
        continue;
      }
      const id = idOf(kind, text, keyOf(fold(text)));
      let entry = entries.get(id);
      if (!entry) {
        // A common word comes back as a name, so that the next request hides it again.
        const shown = rule === "name" ? asName(text) : text;
        entry = { kind, text: shown, id, rule };
        entries.set(id, entry);
      } else if (rule === "always") entry.rule = rule;
      if (id.startsWith("phone:")) for (const digits of phoneWritings(id.slice(6))) write(digits, entry, "always");
      else if (/^date:\d{4}-/.test(id)) {
        if (!dates.has(id.slice(5))) revision += 1;
        dates.add(id.slice(5));
      } else {
        write(text, entry, rule);
        for (const writing of also) write(writing, entry, rule, "short");
        for (const writing of names) write(writing, entry, "name", "short", true);
        // An initial counts as a name only.
        for (const writing of turned) {
          const initial = /(?:^| )\S$/.test(writing);
          write(writing, entry, initial ? "name" : rule, "turned", initial);
        }
      }
    }
  }

  // True when the text writes the common word as a name.
  function isName(folded: Folded, start: number, end: number, edges: readonly [number, number]): boolean {
    const { text, classes, upper } = folded;
    if (start <= edges[0] && end >= edges[1]) return true;
    if (TITLE_BEFORE.test(text.slice(Math.max(0, start - 14), start))) return true;
    for (let at = start; at < end; at += 1) if (classes[at] === LETTER && (at === start || classes[at - 1] !== LETTER) && upper[at] === 0) return false;
    if (!MONTH.test(text.slice(start, end))) return true;
    return !DAY_BEFORE.test(text.slice(Math.max(0, start - 10), start)) && !DATE_AFTER.test(text.slice(end, end + 12));
  }

  function findKnown(source: string, folded: Folded, found: Span[]) {
    const { text, classes, from, to } = folded;
    const size = text.length;
    if (longs.size > 0) {
      const places: number[] = [];
      for (let at = 0; at < size; at += 1) if (classes[at] !== OTHER) places.push(at);
      const plain = places.map((at) => text[at]).join("");
      for (const [key, entry] of longs)
        for (let at = plain.indexOf(key); at !== -1; at = plain.indexOf(key, at + key.length)) found.push({ start: from[places[at]], end: to[places[at + key.length - 1]], weight: key.length, entry });
    }
    if (root.next.size === 0) return;
    let edges: [number, number] | undefined;
    const edgesOf = (): [number, number] => {
      if (edges) return edges;
      let [first, last] = [0, size];
      while (first < size && classes[first] === OTHER) first += 1;
      while (last > 0 && classes[last - 1] === OTHER) last -= 1;
      return (edges = [first, last]);
    };
    const offer = (value: End, start: number, end: number, wide: boolean) => {
      if ((value.single && wide) || (value.rule === "name" && !isName(folded, start, end, edgesOf()))) return;
      const written = source.slice(from[start], to[end - 1]);
      if (value.turned && BREAK.test(written)) return;
      const entry = entryOf(value, written);
      if (classes[end - 1] === DIGIT && /address$/i.test(entry.kind) && RATE_AFTER.test(text.slice(end, end + 10))) return;
      const form = value.own.size === 0 ? "short" : isFullName(entry) ? "name" : undefined;
      // The marks at the start and the end of the value belong to it, such as the last bracket of "Quillcakes (UK)".
      const [before, after] = marksOf(entry.text);
      const first = before !== "" && source.endsWith(before, from[start]) ? from[start] - before.length : from[start];
      const last = after !== "" && source.startsWith(after, to[end - 1]) ? to[end - 1] + after.length : to[end - 1];
      found.push({ start: first, end: last, weight: form === "short" ? value.weight - 0.5 : value.weight, entry, form });
    };
    // Read the value from one place, over the marks between its words.
    const walk = (start: number, place: number, begin: Node, isWide: boolean) => {
      let node = begin;
      let at = place;
      let wide = isWide;
      for (;;) {
        while (at < size && classes[at] !== OTHER) {
          const next = node.next.get(text.charCodeAt(at));
          if (!next) return;
          node = next;
          at += 1;
          if (!node.end) continue;
          if (at === size || classes[at] !== classes[at - 1]) offer(node.end, start, at, wide);
          // "the Mockleys": the "s" stays.
          else if (text.charCodeAt(at) === SMALL_S && (at + 1 === size || classes[at + 1] !== LETTER) && node.end.rule === "always" && at - start >= 4) offer(node.end, start, at, wide);
        }
        const gap = at;
        while (at < size && classes[at] === OTHER) {
          const code = text.charCodeAt(at);
          if (!marks.has(code) || at - gap >= MAX_GAP) return;
          if (!NARROW.has(code)) wide = true;
          at += 1;
        }
        if (at === size) return;
        if (text.charCodeAt(at - 1) === BACKSLASH && afterEscape(text, at + 1)) walk(start, at + 1, node, wide);
      }
    };
    for (let at = 0; at < size; at += 1) {
      const kind = classes[at];
      if (kind === OTHER) continue;
      if (at === 0 || classes[at - 1] !== kind || (kind === LETTER && afterEscape(text, at))) walk(at, at, root, false);
    }
  }

  // The search starts at each word near the end. Three letters and digits or more count, because fewer say nothing. A value that is whole
  // gets its label, so it does not count, also when a longer value starts with it.
  function unfinishedAt(text: string): number {
    const shift = Math.max(0, text.length - MAX_WALK * 2);
    const { text: plain, classes, from } = fold(text.slice(shift));
    const isUnfinished = (start: number): boolean => {
      let node: Node | undefined = root;
      let count = 0;
      for (let at = start; at < plain.length && node; at += 1) {
        if (classes[at] === OTHER) continue;
        node = node.next.get(plain.charCodeAt(at));
        count += 1;
      }
      return node !== undefined && count > 2 && node.end === undefined;
    };
    for (let at = 0; at < plain.length; at += 1) if (classes[at] !== OTHER && (at === 0 || classes[at - 1] !== classes[at]) && isUnfinished(at)) return shift + from[at];
    return text.length;
  }

  function labelOf(entry: Entry): string {
    if (entry.number === undefined) {
      entry.number = (counts.get(entry.kind) ?? 0) + 1;
      counts.set(entry.kind, entry.number);
      given.set(labelKey(entry.kind, entry.number), entry);
    }
    return `[${entry.kind} ${entry.number}]`;
  }

  // The values to replace, in the order of the text. A short form that cuts the full name of a person does not count. The value
  // with the most letters and digits counts first, and then the first one of the text. A shorter one inside it does not count.
  // The rest of one across its edge gets a label of its own.
  function select(text: string, folded: Folded): Span[] {
    const found: Span[] = [];
    if (text.includes("[")) for (const match of text.matchAll(LOOKS_LIKE_LABEL)) if (given.get(labelKey(match[1], match[2]))?.kind !== AUTHOR_KIND) found.push({ start: match.index, end: match.index + match[0].length, kind: QUOTED, id: `quote:${match[0]}` });
    for (const form of findForms(folded)) found.push(form);
    for (const date of findDates(folded, dates)) found.push({ ...date, kind: "Date of birth" });
    findKnown(text, folded, found);
    if (found.length === 0) return found;
    const size = found.map(({ start, end, weight }) => weight ?? sizeOf(text.slice(start, end)));
    const order = [...found.keys()].sort((a, b) => size[b] - size[a] || found[a].start - found[b].start || a - b);
    const covered = new Uint8Array(text.length);
    const chosen: Span[] = [];
    const across: Span[] = [];
    const take = (span: Span) => {
      covered.fill(1, span.start, span.end);
      chosen.push(span);
    };
    // 1 for each place inside a full name.
    const inName = new Uint8Array(text.length + 1);
    for (const { start, end, form } of found) if (form === "name") inName.fill(1, start + 1, end);
    for (const index of order) {
      const span = found[index];
      if (span.form === "short" && (inName[span.start] === 1 || inName[span.end] === 1)) {
        across.push(span);
        continue;
      }
      const [first, last] = [covered[span.start], covered[span.end - 1]];
      if (first === 0 && last === 0) take(span);
      else if (first !== last) across.push(span);
    }
    for (const { start, end, entry, kind } of across) {
      let [from, to] = [start, end];
      while (from < to && (covered[from] === 1 || sizeOf(text[from]) === 0)) from += 1;
      while (to > from && (covered[to - 1] === 1 || sizeOf(text[to - 1]) === 0)) to -= 1;
      const rest = text.slice(from, to);
      if (sizeOf(rest) > 1 && !covered.subarray(from, to).includes(1)) take({ start: from, end: to, kind: entry?.kind ?? kind, id: `rest:${fold(rest).text}` });
    }
    return chosen.sort((a, b) => a.start - b.start);
  }

  function hide(text: string): string {
    if (text === "") return text;
    const folded = fold(text);
    if (/\d/.test(text) && /client|contact|quoted|\[/.test(folded.text))
      for (const [, kind = "", number, bareKind, bareNumber] of text.replace(LOOKS_LIKE_LABEL, "").matchAll(LABEL_START)) said.add(labelKey(bareKind ?? kind, bareNumber ?? number));
    if (folded.text.includes("client")) for (const match of text.matchAll(NO_BRACKETS)) words.add(labelKey(match[1], match[2]));
    const parts: string[] = [];
    let at = 0;
    for (const { start, end, entry: known, kind = QUOTED, id = "" } of select(text, folded)) {
      let entry = known ?? entries.get(id);
      if (!entry) {
        const own = text.slice(start, end);
        entry = { kind, text: kind === QUOTED ? own : oneSpace(own), id, rule: "always" };
        entries.set(id, entry);
      }
      parts.push(text.slice(at, start), labelOf(entry));
      at = end;
    }
    parts.push(text.slice(at));
    return parts.join("");
  }

  // True when the next request finds the value again at this place. It does not, for example, inside a longer word.
  function canHideAgain({ kind, text, id }: Entry, before: string, after: string): boolean {
    if (kind === QUOTED) return true;
    const start = /[\p{L}\d]$/u.test(before) ? before : "";
    const end = /^s/i.test(after) ? after : /^[\p{L}\d]/u.test(after) ? after[0] : "";
    const whole = start + text + end;
    // A form of the value can leave out its marks.
    const [first, last] = marksOf(text).map(({ length }) => length);
    const [from, to] = [start.length, start.length + text.length];
    return select(whole, fold(whole)).some((span) => span.start >= from && span.start <= from + first && span.end <= to && span.end >= to - last && (span.entry?.id ?? span.id) === id);
  }

  function hideData(text: string): string {
    // The keys and many values of a large result come again and again.
    const done = new Map<string, string>();
    const once = (value: string): string => {
      let hidden = done.get(value);
      if (hidden === undefined) done.set(value, (hidden = hide(value)));
      return hidden;
    };
    const inJson = (value: string, field?: string): string => {
      const author = field === "author" ? authors.get(value) : undefined;
      return author ? labelOf(author) : once(value);
    };
    const json = (line: string) => mapJson(line, inJson, (value) => (value.length < 6 ? value : once(value)));
    if (!/[{[]/.test(text)) return hide(text);
    if (isJson(text)) return json(text);
    const parts: string[] = [];
    let plain: string[] = [];
    const flush = () => {
      if (plain.length > 0) parts.push(hide(plain.join("\n")));
      plain = [];
    };
    for (const line of text.split("\n")) {
      if (isJson(line)) {
        flush();
        parts.push(json(line));
      } else plain.push(line);
    }
    flush();
    return parts.join("\n");
  }

  // Put the real values in a part of a text. before is the end of the text before the part. onLeft hears of each label that stays,
  // and of each start of a label that the conversation does not hold.
  function restorePart(part: string, before: string, show: (value: string) => string, onLeft?: () => void): Restored {
    const check = (rest: string) => {
      if (!onLeft) return;
      for (const [, kind = "", number, bareKind, bareNumber] of rest.matchAll(LABEL_START)) if (!said.has(labelKey(bareKind ?? kind, bareNumber ?? number))) onLeft();
    };
    let text = "";
    let shown = "";
    let at = 0;
    for (const match of part.matchAll(ANY_LABEL)) {
      const [whole, kind, number, bareKind, bareNumber] = match;
      const bare = kind === undefined;
      const key = bare ? labelKey(bareKind, bareNumber) : labelKey(kind, number);
      if (bare && words.has(key)) continue;
      const entry = given.get(key);
      const end = match.index + whole.length;
      // A real value that the next request cannot hide must not go in the conversation. So the label stays there.
      if (entry === undefined || !canHideAgain(entry, match.index < 2 ? (before + part.slice(0, match.index)).slice(-2) : part.slice(match.index - 2, match.index), part.slice(end, end + 2))) {
        onLeft?.();
        // The conversation keeps the label of such an author, and the page shows the name.
        if (entry?.kind === AUTHOR_KIND && !onLeft) {
          const between = part.slice(at, match.index);
          text += between + whole;
          shown += between + show(entry.text);
          at = end;
        }
        continue;
      }
      const between = part.slice(at, match.index);
      check(between);
      text += between + entry.text;
      shown += between + show(entry.text);
      at = end;
    }
    check(part.slice(at));
    return { text: text + part.slice(at), show: shown + part.slice(at) };
  }

  const same = (value: string) => value;

  return {
    get revision() {
      return revision;
    },
    know,
    hide,
    hideData,
    unfinishedAt,
    restore: (text) => restorePart(text, "", same).text,
    reader(show) {
      let waits = "";
      let before = "";
      const take = (part: string): Restored => {
        const result = restorePart(part, before, show);
        before = (before + part).slice(-2);
        return result;
      };
      return {
        push(chunk) {
          waits += chunk;
          const from = tailOf(waits, before);
          const ready = waits.slice(0, from);
          waits = waits.slice(from);
          return take(ready);
        },
        end() {
          const rest = waits;
          waits = "";
          return take(rest);
        },
      };
    },
    restoreArguments(json) {
      if (!isJson(json)) return { text: json, unknown: false };
      let unknown = false;
      const text = mapJson(json, (value) => restorePart(value, "", same, () => void (unknown = true)).text);
      return { text, unknown };
    },
    clear() {
      root = { next: new Map() };
      entries = new Map();
      given = new Map();
      counts = new Map();
      dates = new Set();
      words = new Set();
      said = new Set();
      marks = new Set(GAP);
      longs = new Map();
      authors = new Map();
      revision += 1;
    },
  };
}

// The longest text that a label can have, with its marks.
const MAX_LABEL = 64;
const KIND_WORDS = LABEL_KINDS.map((kind) => kind.toLowerCase());

// True when the text can be the start of a label, or is a label whose next character is not here yet.
function canGrow(text: string): boolean {
  if (text === "\\") return true;
  const [, open, rest] = /^(\\?\[\s{0,3})?(.*)$/s.exec(text) ?? ["", undefined, text];
  const plain = rest.toLowerCase().replace(/[\s_-]+/g, " ");
  if (plain === "") return open !== undefined;
  const kinds = open === undefined ? KIND_WORDS.filter((kind) => kind.startsWith("client ")) : KIND_WORDS;
  const numbered = (open === undefined ? /^([a-z ]+?) \d{1,6}$/ : /^([a-z ]+?) ?\d{1,6} ?\\?(?:\]s?)?$/).exec(plain);
  if (numbered) return kinds.some((kind) => kind.replaceAll(" ", "") === numbered[1].replaceAll(" ", ""));
  return kinds.some((kind) => `${kind} `.startsWith(plain));
}

// The end of the label around this place of a text, or the place itself when no label is around it.
export function endOfLabel(text: string, at: number): number {
  const from = Math.max(0, at - MAX_LABEL);
  for (const { index, 0: label } of text.slice(from, at + MAX_LABEL).matchAll(LOOKS_LIKE_LABEL)) {
    const start = from + index;
    if (start < at && start + label.length > at) return start + label.length;
  }
  return at;
}

// The place where the text that must wait starts.
function tailOf(text: string, before: string): number {
  for (let at = Math.max(0, text.length - MAX_LABEL); at < text.length; at += 1) {
    const mark = text[at];
    const isStart = mark === "[" || mark === "\\" || ((mark === "c" || mark === "C") && !/[a-z0-9_[]/i.test(at === 0 ? before.slice(-1) : text[at - 1]));
    if (isStart && canGrow(text.slice(at))) return at;
  }
  return text.length;
}
