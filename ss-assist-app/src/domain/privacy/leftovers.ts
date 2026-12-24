import { textOfDocx, withoutMarks, type CleanDocument, type Shown } from "./clean-file";
import { isCommonWord } from "./common-words";
import { MODEL_KINDS, type PersonalKind } from "./find";
import { DIGIT, fold, LETTER, OTHER } from "./fold";
import { dateOf } from "./made-up-values";
import { isTradeWord } from "./trade-words";
import { cleanCopy, decide, isWordOfText, plainOf, TITLES, type Choices, type CleanCopy, type Decided, type Edit, type ReviewValue, type SourceText } from "./replace";

// The search of a clean copy for each original value and its parts (slice 13 Task 43). Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "Removal of personal data", point 5.
// It has no regard to case, accents, spaces, line ends, hyphens, or punctuation. A match blocks the download.
// It reads three texts: the Markdown, the text of the DOCX blocks, and the text with no mark and no tag. So "J**ane**" is
// "Jane", as a reader sees it.
// CleanCopyReview.tsx tells the person what it does not find.

// start and end are places in the original. inNew: the new text of the person holds the match, so only another text helps.
// isWord: the match can also be a normal word or number, such as "May" or the last four digits of an account. The person can
// keep it at that place. canGroup: the person can keep it together with the same text at other places. A place after a title
// or beside a name is probably the person, so it is never in a group.
export type Leftover = { id: string; start: number; end: number; line: number; text: string; value: string; kind: PersonalKind; isWord: boolean; isName: boolean; canGroup: boolean; inNew: boolean; why: Why };
// What else the text can be, when isWord is true.
export type Why = "word" | "joined" | "number" | "initials" | "date";

type Needle = { plain: string; value: ReviewValue; kind: PersonalKind; isWord: boolean; isAnywhere: boolean; isJoined?: boolean };
// A match in the characters of one text, from the first to after the last.
type Match = { id: string; from: number; to: number; value: ReviewValue; kind: PersonalKind; isWord: boolean; why?: Why };

// Parts of an email or a web address that name no person and no firm.
const NET_WORDS = new Set(
  "info sales admin office hello enquiries enquiry accounts account contact mail email support post reception team help www http https com org net co uk ltd gov ac gmail googlemail hotmail outlook yahoo icloud btinternet aol sky live msn virginmedia talktalk example".split(" "),
);
const UMLAUTS: Readonly<Record<string, string>> = { ä: "ae", ö: "oe", ü: "ue", å: "aa", ø: "oe" };
const TITLE = /^(?:(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)\b\.?\s*(?:(?:and|&)\s*)?)+/i;

// A name or a word stays a question for the person. A number of six digits or fewer can also be a sum.
const isNormal = (plain: string) => isWordOfText(plain) || /^\d{1,6}$/.test(plain);

function needlesOf(values: readonly ReviewValue[], active: Decided["active"], source: SourceText, copy: CleanCopy): Needle[] {
  const needles = new Map<string, Needle>();
  const add = (plain: string, value: ReviewValue, kind: PersonalKind, isWord: boolean, isAnywhere = false) => {
    if (plain.length > 1 && !needles.has(plain)) needles.set(plain, { plain, value, kind, isWord, isAnywhere });
  };
  const byKey = new Map(values.map((value) => [value.key, value]));
  for (const { word, value } of copy.parts) {
    const from = byKey.get(value)!;
    add(word, from, from.kind, isNormal(word));
  }
  for (const value of values) {
    const texts = new Set(active.get(value.key)!.map(({ start, end }) => source.text.slice(start, end)));
    for (const text of texts) {
      const bare = value.kind === "Person" ? text.replace(TITLE, "") : text;
      const plain = plainOf(bare);
      add(plain, value, value.kind, !/[^\p{L}\p{M}\d]/u.test(bare.trim()) && isNormal(plain));
      // "Mueller" for "Müller", and "Müller" for "Mueller".
      if (value.kind === "Person" || value.kind === "Company" || value.kind === "Address") {
        for (const word of bare.toLowerCase().normalize("NFC").match(/[\p{L}\p{M}]+/gu) ?? []) {
          for (const other of [word.replace(/[äöüåø]/g, (one) => UMLAUTS[one]!), word.replace(/([aou])e/g, "$1")]) {
            if (other !== word && other.length > 4 && !isTradeWord(word) && !isTradeWord(other)) add(plainOf(other), value, value.kind, isNormal(plainOf(other)));
          }
        }
      }
      // "O'Mockley" also gives "Mockley".
      if (value.kind === "Person") for (const [, tail] of fold(bare).text.matchAll(/'(\p{L}{3,})/gu)) add(tail!, value, value.kind, isNormal(tail!));
      const national = plain.replace(/^(?:00)?44/, "").replace(/^0+/, "");
      if (value.kind === "Phone" && national.length > 6) add(national, value, value.kind, false, true);
      if (value.kind === "Email" || value.kind === "Website") {
        const [local = "", domain = ""] = value.kind === "Email" ? fold(text).text.split("@") : ["", fold(text).text.replace(/^(?:https?:\/\/)?(?:www\.)?/, "").split("/")[0]];
        const labels = domain.split(".").filter((label) => !NET_WORDS.has(label));
        for (const part of [...local.split(/[._+-]/), ...labels.map(plainOf), ...labels.flatMap((label) => label.split("-"))]) {
          if (part.length > 2 && !NET_WORDS.has(part) && !/^\d+$/.test(part)) add(part, value, "Other", isNormal(part));
        }
      }
      // The first part of a postcode shows the town. It can also be the name of a unit.
      if (value.kind === "Postcode" && plain.length > 5) add(plain.slice(0, -3), value, "Other", true);
    }
  }
  // "apatel" and "patelj" for Asha Patel and Jane Patel.
  for (const { word, value } of copy.joined) {
    // The search finds a plural, and a long last name in each longer word, with no question.
    if (needles.has(word) || copy.parts.some((part) => word === `${part.word}s` || (part.word.length > 5 && word.includes(part.word) && !isNormal(part.word)))) continue;
    // Code cannot know if it is also a normal word, such as "scone" for Sam Cone. So the person decides.
    needles.set(word, { plain: word, value: byKey.get(value)!, kind: "Person", isWord: true, isAnywhere: false, isJoined: true });
  }
  return [...needles.values()];
}

type Read = { text: string; classes: Uint8Array; upper: Uint8Array };

// The matches of the whole values and the words.
function* wordMatches({ text, classes, upper }: Read, needles: readonly Needle[]): Generator<Match> {
  // The letters and digits, with the place of each one.
  const places = new Uint32Array(text.length);
  const chars: string[] = [];
  for (let at = 0; at < text.length; at += 1) {
    if (classes[at] === OTHER) continue;
    places[chars.length] = at;
    chars.push(text[at]!);
  }
  const plain = chars.join("");
  const isOther = (at: number) => at < 0 || at >= text.length || classes[at] === OTHER;
  for (const { plain: needle, value, kind, isWord, isAnywhere, isJoined: isOneWord = false } of needles) {
    const isLong = needle.length > 5;
    const isNumber = /^\d+$/.test(needle);
    const isLetters = /^\p{L}+$/u.test(needle);
    for (let at = plain.indexOf(needle); at !== -1; at = plain.indexOf(needle, at + 1)) {
      const from = places[at]!;
      const to = places[at + needle.length - 1]! + 1;
      let isWhole = to - from === needle.length;
      let isNear = true;
      for (let index = at + 1; !isWhole && isNear && index < at + needle.length; index += 1) {
        const gap = text.slice(places[index - 1]! + 1, places[index]!);
        // Two words next to each other are not a short name, such as "to may" for "Tomay".
        if (gap !== "" && (gap.length > 6 || (!isLong && !/^(?:[.'_-]|- +)$/.test(gap)))) isNear = false;
      }
      // "P a t e l"
      if (!isNear && needle.length > 3 && text.slice(from, to) === [...needle].join(" ")) isNear = true;
      if (!isNear || (isOneWord && !isWhole)) continue;
      const isJoined = isWhole;
      isWhole = isOther(from - 1) && isOther(to);
      const match = { id: needle, from, to, value, kind, isWord, ...(isOneWord ? { why: "joined" as const } : {}) };
      if (isWhole || isAnywhere) yield match;
      else if (!isJoined) continue;
      else if (isLong && !isWord && !isNumber) yield match;
      else if (isLetters) {
        // A short name that a letter or a digit touches: "Patels", "Joneses", "MrSmith", "Patel2", and "JanePatel".
        let start = from;
        let end = to;
        while (!isOther(start - 1)) start -= 1;
        while (!isOther(end)) end += 1;
        const before = text.slice(start, from);
        const after = text.slice(to, end);
        const isCapital = upper[from] === 1 && (upper[from + 1] === 0 || needle.length === 1);
        const startsHere = before === "" || TITLES.has(before) || /^\d+$/.test(before) || (isCapital && classes[from - 1] === LETTER && upper[from - 1] === 0);
        const endsHere = after === "" || /^(?:s|es)?\d*$/.test(after) || (classes[to] === LETTER && upper[to] === 1 && upper[to - 1] === 0);
        const isCommon = isCommonWord(text.slice(start, end));
        if (startsHere && endsHere) yield { ...match, isWord: isWord || isCommon };
        // "JPatel" and "PATELJ", when the list has no first name with a J. In small letters, too many normal words have this form.
        else {
          const isAllCapitals = upper.subarray(start, end).every((one) => one === 1);
          // The last letter is small, so "TONeil" for "O'Neil" counts too.
          const isName = upper[from] === 1 && upper[to - 1] === 0 && endsHere && before.length === 1 && upper[start] === 1;
          if (isName || (isAllCapitals && !isCommon && before.length + after.length === 1)) yield { ...match, from: start, to: end, isWord: true, why: "joined" };
        }
      }
    }
  }
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh twenty-eighth twenty-ninth thirtieth thirty-first".split(" ");
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY = `(\\d{1,2}(?:st|nd|rd|th)?|${[...DAYS].reverse().map((day) => day.replace("-", "[ -]")).join("|")})`;
const DAY_MONTH = new RegExp(`(?<![a-z0-9.,/-])${DAY} (?:day )?(?:of )?${MONTH}(?![a-z0-9])(?:[ ,]{1,2}(\\d{4}|\\d{2})(?!\\d))?`, "g");
const MONTH_DAY = new RegExp(`(?<![a-z0-9])${MONTH} (?:the )?${DAY}(?![a-z0-9])(?:[ ,]{1,2}(\\d{4}|\\d{2})(?!\\d))?`, "g");
// "3-5" and "3.5" are normal numbers, so only "/" can stand between single digits.
const SHORT_DATE = /(?<![a-z0-9]|\d[./-]|[£$€])(?=\d{1,2}\/|\d\d[.-]\d\d)(\d{1,2})[/.-](\d{1,2})(?![a-z0-9%]|[./-]\d)/g;
const dayOf = (text: string) => (/^\d/.test(text) ? Number.parseInt(text, 10) : DAYS.indexOf(text.replace(" ", "-")) + 1);
const monthOf = (text: string) => MONTHS.findIndex((month) => month.startsWith(text.slice(0, 3))) + 1;

type Parts = { initials: ReadonlyMap<string, ReviewValue>; ends: ReadonlyMap<string, ReviewValue>; births: ReadonlyMap<string, { value: ReviewValue; year: string }[]> };

// The parts of a value that are no word of it. Each one can also be something else, so the person decides at each place.
function partsOf(values: readonly ReviewValue[], active: Decided["active"], source: SourceText, copy: CleanCopy): Parts {
  const byKey = new Map(values.map((value) => [value.key, value]));
  const ends = new Map<string, ReviewValue>();
  const births = new Map<string, { value: ReviewValue; year: string }[]>();
  for (const value of values) {
    for (const { start, end } of active.get(value.key)!) {
      const text = source.text.slice(start, end);
      if (value.kind === "Phone" || value.kind === "Account number" || value.kind === "Card number") {
        const digits = plainOf(text).replace(/\D/g, "");
        for (const size of [4, 5, 6]) if (digits.length > size && !ends.has(digits.slice(-size))) ends.set(digits.slice(-size), value);
      }
      if (value.kind === "Date of birth") {
        const [year, month, day] = (dateOf(text) ?? "").split("-");
        if (day === undefined) continue;
        const id = `${Number(day)}-${Number(month)}`;
        births.set(id, [...(births.get(id) ?? []), { value, year: year! }]);
      }
    }
  }
  return { initials: new Map(copy.initials.map(({ word, value }) => [word, byKey.get(value)!])), ends, births };
}

function* partMatches({ text, classes, upper }: Read, { initials, ends, births }: Parts): Generator<Match> {
  if (initials.size > 0) {
    const take = (from: number, to: number): Match[] => {
      const letters = text.slice(from, to).replace(/[^\p{L}]/gu, "");
      const value = initials.get(letters);
      return value === undefined ? [] : [{ id: `initials ${letters}`, from, to, value, kind: "Person", isWord: true, why: "initials" }];
    };
    // "JP" as one word, or a row of single capitals: "J.P.", "J. P.", and "J P".
    let row: { from: number; to: number } | null = null;
    for (const { 0: word, index } of text.matchAll(/[\p{L}\d]+/gu)) {
      const end = index + word.length;
      const isCapital = upper.subarray(index, end).every((one) => one === 1) && classes[index] === LETTER;
      const isNext = row !== null && isCapital && word.length === 1 && /^\.? ?$/.test(text.slice(row.to, index));
      if (isNext) row = { from: row!.from, to: end };
      else {
        if (row !== null) yield* take(row.from, row.to);
        row = isCapital && word.length === 1 ? { from: index, to: end } : null;
        if (isCapital && word.length > 1 && word.length < 6) yield* take(index, end);
      }
    }
    if (row !== null) yield* take(row.from, row.to);
  }
  if (ends.size > 0) {
    for (const { 0: digits, index } of text.matchAll(/(?<![\d£$€]|\d[.,])\d{4,6}(?!\d|[.,]\d)/g)) {
      const value = ends.get(digits);
      if (value !== undefined) yield { id: `end ${digits}`, from: index, to: index + digits.length, value, kind: "Other", isWord: true };
    }
  }
  if (births.size > 0) {
    const take = (match: RegExpMatchArray, day: number, month: number, year: string | undefined): Match[] => {
      const birth = births.get(`${day}-${month}`)?.find((one) => year === undefined || one.year.endsWith(year));
      return birth === undefined ? [] : [{ id: "birth", from: match.index!, to: match.index! + match[0].length, value: birth.value, kind: "Other", isWord: true, why: "date" }];
    };
    for (const match of text.matchAll(DAY_MONTH)) yield* take(match, dayOf(match[1]!), monthOf(match[2]!), match[3]);
    for (const match of text.matchAll(MONTH_DAY)) yield* take(match, dayOf(match[2]!), monthOf(match[1]!), match[3]);
    for (const match of text.matchAll(SHORT_DATE)) yield* take(match, Number(match[1]), Number(match[2]), undefined);
  }
}

const MARKS_AND_TAGS = /<\/?[a-z][^<>]{0,300}>|\]\([^()\n]*\)|[*_`~\\[]/gi;

export function findLeftovers(source: SourceText, copy: CleanCopy, document: CleanDocument, values: readonly ReviewValue[], choices: Choices): Leftover[] {
  const { active, stays } = decide(values, choices);
  return search(copy, document, values, stays, needlesOf(values, active, source, copy), partsOf(values, active, source, copy));
}

// The names of the values that the person keeps, at other places. They do not block the download, because such a name has no
// new text. A normal word counts only after a title or beside a name. leftovers has the places that block.
export function findKeptWords(source: SourceText, copy: CleanCopy, document: CleanDocument, values: readonly ReviewValue[], choices: Choices, leftovers: readonly Leftover[]): Leftover[] {
  const { stays } = decide(values, choices);
  const kept = values.map((value) => ({ ...value, lead: undefined, places: stays.get(value.key)! })).filter(({ kind, places }) => places.length > 0 && (MODEL_KINDS as readonly string[]).includes(kind));
  if (kept.length === 0) return [];
  // The words that the copy would replace without the decision of the person.
  const words = cleanCopy(source, kept, new Map(), 0);
  return search(copy, document, values, stays, needlesOf(kept, stays, source, words), partsOf(kept, stays, source, words)).filter(({ start, end, text, isWord, isName, inNew, why }) => {
    if (inNew || leftovers.some((one) => start < one.end && one.start < end)) return false;
    const isCapital = /^\P{L}*\p{Lu}/u.test(text);
    return !isWord || isName || why === "initials" || (isCapital && (why === "joined" || !isCommonWord(plainOf(text))));
  });
}

function search(copy: CleanCopy, document: CleanDocument, values: readonly ReviewValue[], stays: Decided["stays"], needles: readonly Needle[], parts: Parts): Leftover[] {
  // The edits with their places in the copy.
  let moved = 0;
  const edits = copy.edits.map((edit) => {
    const copyStart = edit.start + moved;
    moved += edit.out.length - (edit.end - edit.start);
    return { ...edit, copyStart, copyEnd: copyStart + edit.out.length, after: moved };
  });
  type PlacedEdit = Edit & { copyStart: number; copyEnd: number; after: number };
  // The last edit that starts at a place of the copy or before it.
  const editAt = (at: number): PlacedEdit | undefined => {
    let low = 0;
    let high = edits.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (edits[middle]!.copyStart <= at) low = middle + 1;
      else high = middle;
    }
    return edits[low - 1];
  };
  // The edit whose new text holds a place of the copy.
  const editWith = (at: number): PlacedEdit | undefined => {
    const edit = editAt(at);
    return edit !== undefined && at < edit.copyEnd ? edit : undefined;
  };
  // Each place that the person left as it is.
  const left = [...stays.values()].flat();
  const kindOf = new Map(values.map(({ key, kind }) => [key, kind]));

  const whole: Shown = { text: copy.text, at: Array.from({ length: copy.text.length }, (_, at) => at) };
  const bare = withoutMarks(whole, MARKS_AND_TAGS);
  const found: (Omit<Leftover, "line"> & { copyStart: number; copyEnd: number })[] = [];
  const seen = new Set<string>();
  for (const { text, at } of [whole, textOfDocx(document), ...(bare === whole ? [] : [bare])]) {
    const folded = fold(text);
    for (const matches of [wordMatches(folded, needles), partMatches(folded, parts)]) {
      for (const { id, from, to, value, kind, isWord, why = /\d/.test(id) ? "number" : "word" } of matches) {
        const copyStart = at[folded.from[from]!]!;
        const copyEnd = at[folded.to[to - 1]! - 1]! + 1;
        if (seen.has(`${copyStart}:${copyEnd}`)) continue;
        const first = editWith(copyStart);
        const last = editWith(copyEnd - 1);
        const typed = [first, last].find((edit) => edit?.isTyped === true);
        // Code never puts an original value in a new one, so a match in its text is an accident.
        if (typed === undefined && first !== undefined && last !== undefined) continue;
        seen.add(`${copyStart}:${copyEnd}`);
        const start = first?.end ?? copyStart - (editAt(copyStart)?.after ?? 0);
        const end = last?.start ?? copyEnd - (editAt(copyEnd - 1)?.after ?? 0);
        if (typed === undefined && left.some((place) => place.start <= start && end <= place.end)) continue;
        const shown = copy.text.slice(copyStart, copyEnd);
        const isName = why !== "initials" && isWord && isByName(folded, from, to, (place) => {
          const near = editWith(at[folded.from[place]!]!);
          return near !== undefined && near.key !== null && kindOf.get(near.key) === "Person";
        });
        found.push({
          id: `${start}:${id}`,
          start,
          end,
          text: shown,
          value: typed?.key ?? value.key,
          kind,
          isWord: isWord && typed === undefined,
          isName,
          canGroup: isWord && typed === undefined && !isName && (why === "initials" || (shown === shown.toLowerCase() && /\p{L}/u.test(shown))),
          inNew: typed !== undefined,
          why,
          copyStart,
          copyEnd,
        });
      }
    }
  }
  // A whole value comes before its parts at the same place.
  found.sort((a, b) => b.copyEnd - b.copyStart - (a.copyEnd - a.copyStart) || a.copyStart - b.copyStart);
  const taken = new Uint8Array(copy.text.length);
  const kept = found.filter(({ copyStart, copyEnd }) => {
    if (taken.subarray(copyStart, copyEnd).includes(1)) return false;
    taken.fill(1, copyStart, copyEnd);
    return true;
  });
  kept.sort((a, b) => a.copyStart - b.copyStart);
  let line = 1;
  let place = 0;
  return kept.map(({ copyStart, copyEnd: _, ...one }) => {
    for (let next = copy.text.indexOf("\n", place); next !== -1 && next < copyStart; next = copy.text.indexOf("\n", place)) {
      line += 1;
      place = next + 1;
    }
    return { ...one, line };
  });
}

// True for a word after a title or an initial, or beside a name that the copy replaced.
function isByName({ text, classes, upper }: Read, from: number, to: number, isName: (at: number) => boolean): boolean {
  let before = from - 1;
  while (before >= 0 && from - before < 4 && /[ .-]/.test(text[before]!)) before -= 1;
  let after = to;
  while (after < text.length && after - to < 2 && /[ -]/.test(text[after]!)) after += 1;
  if (after < text.length && classes[after] !== OTHER && isName(after)) return true;
  if (before < 0 || before === from - 1 || classes[before] === OTHER) return false;
  let start = before;
  while (start > 0 && classes[start - 1] !== OTHER) start -= 1;
  const word = text.slice(start, before + 1);
  return TITLES.has(word) || (word.length === 1 && classes[start] !== DIGIT && upper[start] === 1) || isName(before);
}
