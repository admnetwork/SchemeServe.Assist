import type { ClientDetail } from "../case/clients";
import { compositeSuffixes, parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { questionName } from "../quote/proposed-client";
import type { CaseAnswer } from "../rule-test/case";
import { isCommonWord, isNameWord } from "./common-words";
import { fold } from "./fold";
import { phoneDigits, readDate } from "./forms";
import { isTradeWord } from "./trade-words";

// The personal data that code knows (slice 13 Task 12): the names, addresses, emails, phone numbers, and dates of birth of a
// case and its client. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Hide personal data", point 2.
// Code finds an answer by the control type of its question, by its reserved name, and by the names that Core gives to the
// parts of a name, an address, and an email. A clear name, such as "Drivers_DateOfBirth", counts too, because no control type
// says that the date of another person is a date of birth. Each other text answer gives nothing.
// The values stay in page memory.

export const LABEL_KINDS = [
  ...(["Client name", "Client first name", "Client last name", "Client company", "Client address", "Client street", "Client town", "Client county"] as const),
  ...(["Client postcode", "Client email", "Client phone", "Client date of birth"] as const),
  // Another person or another address of the case, such as a director or a risk address.
  ...(["Contact name", "Contact first name", "Contact last name", "Address", "Street", "Town", "County", "Postcode", "Email", "Phone", "Date of birth"] as const),
  // A user who wrote a note of the scheme. No client and no contact, so only the full name counts. See labels.ts.
  "Note author",
  // Code finds it by its form only.
  "National Insurance number",
  // A text of a person or a source that looks like a label.
  "Quoted text",
] as const;

export type LabelKind = (typeof LABEL_KINDS)[number];

export type KnownValue = Readonly<{
  kind: LabelKind;
  // The form that comes back in place of the label.
  text: string;
  // Other writings of the same value. They get the same label, but not when another value has the same writing. See labels.ts.
  also?: readonly string[];
  // Writings that count only when each word starts with a capital letter, such as "J Mockley".
  asName?: readonly string[];
  // Writings with the last name first. A line end or the end of a sentence between the names does not count.
  turned?: readonly string[];
  // "name": the value is a common word, so it counts only where the text writes it as a name. See labels.ts.
  rule: "always" | "name";
}>;

// What code knows of one case. Each part can be absent, for example when a read failed.
export type PersonalData = Readonly<{
  client?: Readonly<Partial<Record<keyof ClientDetail, string | number | null>>>;
  answers?: readonly CaseAnswer[];
  set?: QuestionSet;
  // The names of the users who wrote the notes of the scheme (slice 13 Task 29).
  authors?: readonly string[];
}>;

type Who = "Client" | "Contact";
type Part = "title" | "first" | "last" | "person" | "company" | "line" | "town" | "county" | "postcode" | "address" | "phone" | "email" | "birth";
type Role = Readonly<{ part: Part; client: boolean }>;

// The words of an answer with no value, in small letters.
const NO_ANSWER = new Set("none nil null unknown same other tbc tba tbd yes no ditto x xx xxx".split(" "));
// The same with each connecting word and each title. No value holds only such words, because its label would then stand in
// each second sentence. A name can still hold one, such as "John Lord".
const NO_WORDS = new Set([...NO_ANSWER, ..."and or the of with aka nee mr mrs miss ms mx dr sir dame lord lady prof professor rev reverend captain capt".split(" ")]);
const NO_TEXTS = new Set([
  ...["n a", "t a", "not applicable", "not known", "not given", "not provided", "not supplied", "not stated", "not available", "not disclosed", "to be confirmed", "to be advised", "to follow"],
  ...["as above", "as before", "as below", "see above", "same as above", "same as before", "same address", "same as client", "same as correspondence", "same as correspondence address", "trading as"],
]);

// A title that is also a last name. The gate lets it through as a last name only.
const TITLE_NAMES = new Set(["lord", "lady", "sir", "dame", "captain", "professor", "reverend"]);

// "NA" with two capitals is "not applicable". "Na" is a name.
function saysNothing(text: string, noWords: ReadonlySet<string> = NO_WORDS): boolean {
  const words = fold(text).text.replace(/[^\p{L}\d]+/gu, " ").trim();
  return words === "" || text.trim() === "NA" || NO_TEXTS.has(words) || words.split(" ").every((word) => noWords.has(word));
}

// The text with one space between its words. Empty for an answer with no value.
function clean(text: unknown): string {
  const words = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return saysNothing(words, NO_ANSWER) ? "" : words;
}
// An address and a long list of people keep their lines, so that code can read each line alone.
const cleanFor = (part: Part, text: unknown): string =>
  clean(typeof text === "string" && (part === "address" || part === "line" || text.length > MAX_VALUE) ? text.trim().replace(/[ ,;]*[\r\n]+/g, part === "address" || part === "line" ? ", " : "; ") : text);
// The text with no mark at its start and its end, such as "Testley" for "Testley.".
const bare = (text: string): string => text.replace(/^[^\p{L}\p{M}\d]+|[^\p{L}\p{M}\d]+$/gu, "");
const wordsOf = (text: string): string[] => fold(text).text.match(/[\p{L}\d']+/gu) ?? [];
const isCommon = (text: string): boolean => wordsOf(text).every((word) => isCommonWord(word));
// Three words in a row are no accident, also when each one is common.
const ruleOf = (text: string): KnownValue["rule"] => (isCommon(text) && wordsOf(text).length < 3 ? "name" : "always");
// An address of two words or more, such as "2 High Street" or "Willow Lane", counts in each letter case.
const addressRule = (text: string): KnownValue["rule"] => (text.includes(" ") ? "always" : ruleOf(text));
// A value of one character hides nothing of use, and hides too much.
const isUseful = (text: string): boolean => fold(text).text.replace(/[^\p{L}\d]/gu, "").length > 1;

const TITLE = /^(?:(?:mr|mrs|miss|ms|mx|dr|sir|dame|lord|lady|prof|professor|rev|reverend|captain|capt)\b\.? ?(?:(?:&|and) )?)+/i;
// Small words inside a last name, such as "van der Berg".
const PARTICLES = new Set(["van", "von", "der", "den", "de", "del", "della", "di", "da", "dos", "du", "la", "le", "al", "el", "bin", "ibn", "st", "ter", "ten"]);
const COMPANY_END = /[ ,]+(?:ltd|limited|plc|llp|llc|inc|cic|cio|lp|& co|and co)\.?$/i;
const COMPANY =
  /\d|&|\b(?:ltd|limited|plc|llp|llc|inc|cic|cio|lp|co|company|group|holdings|partners|partnership|trading|services|sons|association|society|club|trust|council|charity|school|academy|properties|estates|developments|construction)\b/i;

// Code reads the parts of a longer value alone: the parts between semicolons and line ends, and then between commas. A part
// that is still longer counts as a whole only. Its words can take minutes to read, and no name or address is so long.
const MAX_VALUE = 200;
function shortParts(text: string): string[] {
  let parts = [text];
  for (const mark of [";", ","]) parts = parts.flatMap((part) => (part.length > MAX_VALUE ? part.split(mark) : [part]));
  return [...new Set(parts.map(clean))].filter((part) => part !== "");
}
const wholeOnly = (kind: LabelKind, text: string): KnownValue[] => [{ kind, text, rule: "always" }];

const pairs = (text: string) => [text, text.replace(/ ?& ?/g, " and "), text.replace(/ and /gi, " & ")];

// The words that say only what kind of firm it is.
const FIRM_WORDS = new Set(
  (
    "ltd limited plc llp llc inc cic cio lp co company group holdings holding partners partnership trading services service sons son daughters daughter bros brothers sisters sister family associates association " +
    "society club trust council charity school academy properties estates developments development construction enterprises enterprise industries solutions uk gb and the of"
  ).split(" "),
);
// "& Sons", "Bros", and more words that come after the last name of a person.
const KIN = / ?(?:&|\+|\band\b) ?(?:sons?|daughters?|brothers?|sisters?|family|co|company|partners?|associates)\b.*$| (?:bros|brothers|sisters|family)\b.*$/i;
const BRACKETS = / ?\(([^()]*)\)?/g;
const plainWord = (word: string) => fold(bare(word)).text.replace(/'s$/, "");
// A word of a trade that is no last name. "Flood" is both, so "Jane Quill Flood" is a person.
const isOnlyTrade = (word: string) => plainWord(word).length > 2 && isCommonWord(plainWord(word)) && !isNameWord(plainWord(word));

const isFirmWord = (word: string) => FIRM_WORDS.has(plainWord(word)) || isTradeWord(plainWord(word)) || isOnlyTrade(word);

// The people inside the name of a firm, such as "Jane Testley Services" and "J Testley & Sons". Each single word counts as a
// name only, because it can also be a word that the firm made up.
function peopleOfFirm(who: Who, name: string): KnownValue[] {
  const plain = withoutTitle(name.replace(BRACKETS, "").replace(/^the /i, ""));
  const beforeKin = plain.replace(KIN, "");
  const words = beforeKin.split(" ");
  const cut = words.findIndex((word, at) => at > 0 && isFirmWord(word) && !/^(?:&|and)$/i.test(word));
  const rest = bare((cut === -1 ? words : words.slice(0, cut)).join(" ").replace(/ (?:&|and)$/i, "")).replace(/['’]s$/, "");
  const names = rest.split(JOIN).flatMap((part) => part.split(/ ?, ?/)).map(withoutTitle).filter((part) => part !== "");
  const isLastOnly = names.length === 1 && (!rest.includes(" ") || PARTICLES.has(rest.split(" ")[0].toLowerCase()));
  let values: KnownValue[] = [];
  if (names.length > 1) values = couple(who, names);
  else if (isLastOnly) values = beforeKin !== plain || TITLE.test(name) ? person(who, "", rest) : [];
  else if (names.length === 1 && rest.split(" ").length < 5 && (!isCommonWord(plainWord(rest.split(" ")[0])) || /^\S\b/.test(rest) || isNameWord(plainWord(rest.split(" ")[0])))) values = onePerson(who, rest);
  // "Jane Flood Services" can be a person or a firm for a flood, so only the full name counts, and not "Flood" alone.
  if (cut === 1 && isNameWord(plainWord(words[1]))) values.push(...person(who, bare(words[0]), bare(words[1])).filter(({ text }) => text.includes(" ")));
  return values
    .filter(({ text }) => text.includes(" ") || !isCommonWord(plainWord(text)) || isNameWord(plainWord(text)))
    .map((value) => (value.text.includes(" ") ? value : { ...value, rule: "name" }));
}

function company(who: Who, name: string): KnownValue[] {
  if (name === "") return [];
  const short = name.replace(COMPANY_END, "");
  const several = wordsOf(short).length > 1;
  const noThe = short.replace(/^the /i, "");
  const also = several ? [...pairs(name), ...pairs(short), ...pairs(`${short} Limited`), ...pairs(`${short} Ltd`), ...(noThe.includes(" ") ? pairs(noThe) : [])] : [`${short} Limited`, `${short} Ltd`];
  const values: KnownValue[] = [{ kind: "Client company", text: name, also: [...new Set(also)].filter((text) => text !== name), rule: ruleOf(name) }];
  values.push(...peopleOfFirm(who, name));
  // Each other word, such as "Heron", can also be a word of plain English, so it counts as a name only.
  const words = new Set(name.split(/[\s&+/,-]+/).map((word) => bare(word).replace(/['’]s$/, "")));
  for (const text of words) if (text !== name && !FIRM_WORDS.has(plainWord(text)) && !isCommonWord(plainWord(text))) values.push({ kind: "Client company", text, rule: "name" });
  return values;
}

// The words of a name, with no small word such as "van".
const piecesOf = (whole: string) => whole.split(/[ -]/).filter((piece) => piece !== "" && !PARTICLES.has(piece.toLowerCase()));

// first and last can be empty.
function person(who: Who, first: string, last: string): KnownValue[] {
  const values: KnownValue[] = [];
  if (first !== "" && last !== "") {
    const names = first.split(/[ -]/).filter((name) => name !== "");
    const initials = names.map((name) => name[0]).join(" ");
    const text = `${first} ${last}`;
    // One half of a double last name, such as "Mockley" of "Mockley-Smythe", is common in file names.
    const halves = piecesOf(last).filter((piece) => piece !== last && piece.length > 1);
    values.push({
      kind: `${who} name`,
      text,
      also: [...(names.length > 1 ? [`${names[0]} ${last}`] : []), ...halves.flatMap((half) => [`${first} ${half}`, `${names[0]} ${half}`])],
      asName: [last, ...halves].flatMap((name) => [`${initials} ${name}`, `${names[0][0]} ${name}`]),
      turned: [`${last} ${first}`, `${last} ${names[0]}`, `${last} ${initials}`, `${last} ${names[0][0]}`],
      rule: ruleOf(text),
    });
  }
  const parts = (kind: LabelKind, whole: string) => {
    const pieces = piecesOf(whole).map(bare);
    // "O'Mockley" also gives "Mockley".
    const tails = pieces.flatMap((piece) => /^\p{L}{1,2}['`´‘’]([\p{L}\p{M}]{3,})$/u.exec(piece)?.[1] ?? []);
    for (const text of new Set([bare(whole), ...pieces, ...tails])) if (text !== "") values.push({ kind, text, rule: ruleOf(text) });
  };
  parts(`${who} first name`, first);
  parts(`${who} last name`, last);
  return values;
}

// The first name and the last name of a text with one person. A small word such as "van" belongs to the last name.
function onePerson(who: Who, name: string): KnownValue[] {
  const words = name.split(" ");
  let lastAt = Math.max(0, words.length - 1);
  while (lastAt > 1 && PARTICLES.has(words[lastAt - 1].toLowerCase())) lastAt -= 1;
  return person(who, words.slice(0, lastAt).join(" "), words.slice(lastAt).join(" "));
}

const withoutTitle = (name: string) => name.replace(TITLE, "").trim();
// True for a text with usual titles only, such as "Mrs" or "Prof. Dr", and for an empty text.
export const isOnlyTitle = (text: string): boolean => withoutTitle(text.trim()) === "";

// The marks between two people.
const JOIN = / ?(?:&|\+|\/|;|\band\b) ?/i;

// The first name and the last name from two fields. A first name can hold two people, such as "John and Jane".
function people(who: Who, first: string, last: string): KnownValue[] {
  if (first.length > MAX_VALUE || last.length > MAX_VALUE) {
    const each = (kind: LabelKind, text: string, isLast: boolean) =>
      shortParts(text).flatMap((part) => (part.length > MAX_VALUE ? wholeOnly(kind, part) : isLast ? people(who, "", part) : people(who, part, last.length > MAX_VALUE ? "" : last)));
    return [...each(`${who} first name`, first, false), ...each(`${who} last name`, last, true)];
  }
  // "Testley (Decd)" as written, and then the name without the brackets.
  if (/\(/.test(first + last)) {
    const [one, two] = [first, last].map((text) => clean(text.replace(BRACKETS, "")));
    if (one !== "" || two !== "") return [...(first === "" || last === "" ? [] : wholeText(`${who} name`, `${first} ${last}`)), ...people(who, one, two), ...inBrackets(who, `${first} ${last}`)];
  }
  const split = (text: string) => text.split(JOIN).flatMap((part) => part.split(/ ?, ?/)).filter((part) => part !== "");
  const firsts = split(first).map(withoutTitle).filter((part) => part !== "");
  // "Lord" can also be a last name.
  const lasts = split(last).map((part) => withoutTitle(part) || part);
  if (firsts.length < 2 && lasts.length < 2) return person(who, firsts[0] ?? "", lasts[0] ?? "");
  const both: KnownValue[] = first === "" || last === "" ? [] : wholeText(`${who} name`, `${first} ${last}`);
  if (lasts.length < 2) return [...both, ...firsts.flatMap((name) => person(who, name, lasts[0] ?? ""))];
  if (lasts.length === firsts.length) return [...both, ...firsts.flatMap((name, at) => person(who, name, lasts[at]))];
  // Nobody can say who has which last name.
  return [...both, ...firsts.flatMap((name) => person(who, name, "")), ...lasts.flatMap((name) => person(who, "", name))];
}

// The words in the brackets of a name, such as an earlier last name. "Decd" and "Senior" are no names.
function inBrackets(who: Who, name: string): KnownValue[] {
  return [...name.matchAll(BRACKETS)].flatMap(([, inner]) => {
    const words = inner.replace(/^(?:n[ée]e|formerly|previously|known as|aka|was)\b\.? ?/i, "").trim();
    return words === "" || /^(?:the )?(?:decd?|deceased|late|senior|junior|snr|jnr|sr|jr|uk|gb)\.?$/i.test(words) || words.split(" ").every(isFirmWord) ? [] : person(who, "", withoutTitle(words));
  });
}

// A text with more than one person, as one value. It comes back as written.
function wholeText(kind: LabelKind, text: string): KnownValue[] {
  const plain = text.split(JOIN).map(withoutTitle).join(" and ");
  return [{ kind, text, also: [...new Set([...pairs(text), ...pairs(plain)])].filter((form) => form !== text), rule: ruleOf(text) }];
}

// Two people or more in one text, such as "Zeb and Wilma Fakenham". A person with no last name has the last name of the last one.
// "Quill & Feather" has no proof of a first name, so each word is a last name, and no person has the name "Quill Feather".
function couple(who: Who, names: readonly string[]): KnownValue[] {
  const lastOne = names[names.length - 1];
  if (!lastOne.includes(" ")) return names.flatMap((name) => (name.includes(" ") ? onePerson(who, name) : person(who, "", name)));
  const values = onePerson(who, lastOne);
  const last = values.find(({ kind }) => kind === `${who} last name`)?.text ?? "";
  for (const name of names.slice(0, -1)) values.push(...(/^\S+$|\s\S\.?$/.test(name) ? person(who, name, last) : onePerson(who, name)));
  return values;
}

// "T/A", "t/as", "T.A.", "trading as", and "trading name" between a person or a firm and the name of its trade.
const TRADING = /(?:^|[ ,;(-]+)(?:t ?[/\\] ?as?\.?|t\.as?\.?|trading (?:as|name)(?: is)?)(?=[ :)]|$)[ :)-]*/i;

// The two sides of a text of a sole trader. Undefined for each other text.
function sidesOf(name: string): [string, string] | undefined {
  // "TA" in capitals counts between two words only. "T.A. Testley" has two initials.
  const text = name.replace(/(?<=\S[ ,(]+)TA(?=[ )]+\S)/, "T/A");
  const match = TRADING.exec(text);
  if (!match || (match.index === 0 && /^t\./i.test(match[0]))) return undefined;
  const left = text.slice(0, match.index).replace(/[ ,]+(?:also|formerly|previously|currently|now)$/i, "");
  return [clean(left), clean(text.slice(match.index + match[0].length).replace(/\)$/, ""))];
}

function firm(who: Who, name: string): KnownValue[] {
  const sides = sidesOf(name);
  if (!sides) return company(who, name);
  const [left, right] = sides;
  const values = left === "" ? [] : wholeName(who, left);
  if (right === "") return values;
  values.push(...firm(who, right));
  if (left !== "") values.push({ kind: "Client company", text: name, also: [name.replace(TITLE, ""), ...[left, withoutTitle(left)].flatMap((one) => [`${one} T/A ${right}`, `${one} trading as ${right}`])].filter((text) => text !== name), rule: ruleOf(name) });
  return values;
}

// True for "Jane Testley Marine" and "Quillton Marine & Haulage". A text of two words, such as "Zeb Fire", is read as a person, because
// nobody can say which one it is, and a person has more to hide.
function hasTradeEnd(name: string): boolean {
  const parts = name.replace(BRACKETS, "").split(JOIN).map((part) => part.split(" "));
  if (parts.length > 1) return parts.slice(1).some((words) => words.every(isOnlyTrade));
  return parts[0].length > 2 && !TITLE.test(name) && isOnlyTrade(parts[0][parts[0].length - 1]);
}

// "Zebworth Marine" can be a person or a firm, so "Marine" alone gets no label. A title, or a comma as in "Marine, Zeb", proves a person.
function isLastWordTrade(name: string): boolean {
  const words = name.replace(BRACKETS, "").split(" ");
  return words.length > 1 && !name.includes(",") && !name.split(JOIN).some((part) => TITLE.test(part)) && isOnlyTrade(words[words.length - 1]);
}

function clientName(who: Who, name: string): KnownValue[] {
  const values = wholeName(who, name);
  if (who !== "Client" || sidesOf(name) || !isLastWordTrade(name)) return values;
  // The forms with an initial, such as "Z Marine", also for a name of three words.
  if (hasTradeEnd(name) && !JOIN.test(name)) values.push(...onePerson(who, clean(name.replace(BRACKETS, ""))).filter(({ text }) => text.includes(" ")));
  const last = plainWord(name.replace(BRACKETS, "").split(" ").pop() ?? "");
  return values.filter(({ text }) => plainWord(text) !== last);
}

// A name in one text. It can be a company, and then its words are not the names of a person.
function wholeName(who: Who, name: string): KnownValue[] {
  if (sidesOf(name)) return firm(who, name);
  const hasTitle = TITLE.test(name);
  // "Mr Zeb Trust" is a person, and "Mr Zeb Testley Trust" is a firm.
  const isShort = hasTitle && withoutTitle(name).split(" ").length < 3;
  if ((!isShort && COMPANY.test(name.replaceAll("&", " "))) || KIN.test(name) || /['’]s /.test(name) || hasTradeEnd(name)) return company(who, name);
  const inside = name.replace(BRACKETS, "");
  if (inside !== name && clean(inside) !== "") return [...wholeText(`${who} name`, name), ...wholeName(who, clean(inside)), ...inBrackets(who, name)];
  const names = name.split(JOIN).map(withoutTitle).filter((text) => text !== "");
  if (names.length === 0) return [];
  const parts = names.map((text) => text.split(/ ?, ?/).filter((part) => part !== ""));
  const both = names.length === 1 ? [] : wholeText(!hasTitle && /[&+]/.test(name) ? "Client company" : `${who} name`, name);
  if (parts.every((part) => part.length < 2)) return names.length === 1 ? onePerson(who, names[0]) : [...both, ...couple(who, names)];
  // "Mockley, John and Jane" has the last name first. Each other list gives one name in each part.
  const [[last, first, ...more], ...others] = parts;
  const isTurned = first !== undefined && more.length === 0 && others.every((part) => part.length === 1) && (!last.includes(" ") || PARTICLES.has(last.split(" ")[0].toLowerCase()));
  if (isTurned) return [...both, ...[first, ...others.map(([part]) => part)].flatMap((part) => person(who, withoutTitle(part), last))];
  return [...both, ...parts.flat().flatMap((part) => onePerson(who, withoutTitle(part)))];
}

const STREETS: readonly (readonly [string, string])[] = [
  ["street", "st"],
  ["road", "rd"],
  ["avenue", "ave"],
  ["lane", "ln"],
  ["close", "cl"],
  ["drive", "dr"],
  ["court", "ct"],
  ["court", "crt"],
  ["crescent", "cres"],
  ["gardens", "gdns"],
  ["place", "pl"],
  ["square", "sq"],
  ["terrace", "ter"],
  ["grove", "gr"],
];

function streetForms(line: string): string[] {
  const forms: string[] = [];
  for (const [long, short] of STREETS)
    for (const [word, other] of [
      [long, short],
      [short, long],
    ]) {
      const form = new RegExp(`\\b${word}\\b\\.?$`, "i");
      if (form.test(line)) forms.push(line.replace(form, other));
    }
  return forms;
}

// "Flat 2", "Unit 5B", or "Flat A", and the rest of the line after it.
const UNIT = /^(?:flat|unit|apartment|apt|suite|studio|room|maisonette)\.? (?:no\.? ?)?(?:\d{1,4}[a-z]?|[a-z]\d{0,3})(?![a-z\d])/i;

// Words that end the name of a street or a building.
const STREET_WORDS = new Set([
  ...STREETS.flat(),
  ..."way hill park row mews walk view house green parade yard wharf quay estate circus rise end croft meadow meadows field fields building buildings lodge cottage cottages farm gate vale".split(" "),
]);
const isStreetWord = (word: string | undefined) => word !== undefined && STREET_WORDS.has(word.toLowerCase().replace(/\.$/, ""));
const POSTCODE_END = /^(.*\S)[ ,]+[a-z]{1,2}\d[a-z\d]? ?\d[a-z]{2}$/i;

// A line and each part of it that a person can write alone: "Flat 2 14 Willow Lane" also gives "14 Willow Lane".
function partsOf(line: string): string[] {
  const parts = new Set<string>();
  const add = (text: string) => {
    const part = text.replace(/^[ ,;/-]+|[ ,;]+$/g, "");
    if (part === "" || parts.has(part) || (part !== line && isStreetWord(part))) return;
    parts.add(part);
    for (const piece of part.split(/[,;]/)) add(piece);
    const code = POSTCODE_END.exec(part);
    if (code) add(code[1]);
    // "14 Willow Lane Testford" has no mark after the street, so the street word is the end of it.
    const words = part.split(" ");
    for (let at = 1; at < words.length - 1; at += 1) {
      if (!isStreetWord(words[at]) || isStreetWord(words[at + 1]) || (/^st\.?$/i.test(words[at]) && /\d/.test(words[at - 1]))) continue;
      add(words.slice(0, at + 1).join(" "));
      add(words.slice(at + 1).join(" "));
      break;
    }
    const unit = UNIT.exec(part);
    if (unit) add(part.slice(unit[0].length));
    // "The Old Fakery 14 Willow Lane" has a house number inside.
    const inner = /^\D* (?=\d+[a-z]?(?:-\d+[a-z]?)? \D)/i.exec(part);
    if (inner && !unit) {
      add(part.slice(0, inner[0].length));
      add(part.slice(inner[0].length));
    }
  };
  add(line);
  return [...parts];
}

function addressLine(client: boolean, line: string): KnownValue[] {
  return partsOf(line).flatMap((part) => {
    // A house number alone is in too many texts.
    if (!/\p{L}/u.test(part)) return [];
    // "flat 2" is also a normal text, so a unit alone counts only with a capital letter.
    const rule = UNIT.exec(part)?.[0] === part ? "name" : addressRule(part);
    const values: KnownValue[] = [{ kind: client ? "Client address" : "Address", text: part, also: streetForms(part), rule }];
    const street = part.replace(/^[^ ]*\d[^ ]*[ ,]+/, "");
    if (street !== part && street.includes(" ")) values.push({ kind: client ? "Client street" : "Street", text: street, also: streetForms(street), rule: addressRule(street) });
    return values;
  });
}

function valuesOf({ part, client }: Role, text: string): KnownValue[] {
  const who: Who = client ? "Client" : "Contact";
  if (text.length > MAX_VALUE && ["person", "company", "line", "address"].includes(part)) {
    const parts = shortParts(text);
    if (parts.length > 1 || parts[0] !== text) return parts.flatMap((one) => valuesOf({ part, client }, one));
  }
  const isLong = text.length > MAX_VALUE;
  const always = (kind: LabelKind, value = text): KnownValue[] => [{ kind, text: value, rule: "always" }];
  switch (part) {
    case "title":
      return [];
    case "first":
      return people(who, text, "");
    case "last":
      return people(who, "", text);
    case "person":
      return isLong ? wholeOnly(`${who} name`, text) : clientName(who, text);
    case "company":
      return isLong ? wholeOnly("Client company", text) : firm(who, text);
    case "line":
    case "address":
      return isLong ? wholeOnly(client ? "Client address" : "Address", text) : addressLine(client, text);
    case "town":
      return [{ kind: client ? "Client town" : "Town", text, rule: ruleOf(text) }];
    case "county":
      return [{ kind: client ? "Client county" : "County", text, rule: ruleOf(text) }];
    case "postcode":
      return /\d/.test(text) ? always(client ? "Client postcode" : "Postcode") : [];
    case "email":
      return text.includes("@") ? always(client ? "Client email" : "Email") : [];
    case "phone":
      return phoneDigits(text) === undefined ? [] : always(client ? "Client phone" : "Phone");
    case "birth": {
      const day = text.replace(/[T ]\d\d:\d\d.*$/, "");
      return readDate(day) === undefined ? [] : always(client ? "Client date of birth" : "Date of birth", day);
    }
  }
}

const RESERVED: Readonly<Record<string, Role>> = {
  "client.firstname": { part: "first", client: true },
  "client.surname": { part: "last", client: true },
  clientname: { part: "person", client: true },
  clientaddress: { part: "address", client: true },
  correspondenceaddress: { part: "address", client: true },
  clientemail: { part: "email", client: true },
  clienttelephone: { part: "phone", client: true },
  clientmobile: { part: "phone", client: true },
  dd_bankaccountname: { part: "person", client: true },
};

// The parts that Core adds to the name of a composite question: COMPOSITE_SUFFIXES in control-types.ts.
const SUFFIXES: Readonly<Record<string, Part>> = {
  title: "title",
  firstname: "first",
  surname: "last",
  addressline1: "line",
  addressline2: "line",
  towncity: "town",
  county: "county",
  postcode: "postcode",
  email: "email",
  confirmemail: "email",
};

const CONTROLS: Readonly<Partial<Record<string, Part>>> = {
  "Client.CompanyName": "company",
  "Client.ContactName": "person",
  "Standard.ContactName": "person",
  "Client.Address": "address",
  "Client.AddressNoPostCode": "address",
  Address: "address",
  AddressNoPostCode: "address",
  ePostcode_Address_Lookup: "address",
  "Client.Phone": "phone",
  "Client.MobilePhone": "phone",
  "Client.Email": "email",
  "Client.EmailAndPassword": "email",
  "Client.DOB": "birth",
  Postcode: "postcode",
};

// A name that says what the answer is. The end of the name counts, so "PhoneCover" gives nothing.
const CLEAR_NAMES: readonly (readonly [RegExp, Part])[] = [
  [/(?:first_?name|forenames?)$/, "first"],
  [/(?:surname|last_?name)$/, "last"],
  [/full_?name$/, "person"],
  [/(?:date_?of_?birth|birth_?date|dob)$/, "birth"],
  [/e?mail(?:_?address)?$/, "email"],
  [/(?:phone|mobile)(?:_?(?:no|number))?$/, "phone"],
];

// The role of each answer name, in small letters and with no row, that the control types of the set give.
function controlRoles(set: QuestionSet | undefined): Map<string, Role> {
  const roles = new Map<string, Role>();
  const add = (name: string, controlType: string | null) => {
    const type = parseControlType(controlType);
    const part = type === null ? undefined : CONTROLS[type];
    if (type === null || part === undefined) return;
    const client = type.startsWith("Client.");
    roles.set(name.toLowerCase(), { part, client });
    const suffixes = type === "Client.EmailAndPassword" ? ["Email", "ConfirmEmail"] : compositeSuffixes(type);
    for (const suffix of suffixes) roles.set(questionName(name, suffix).toLowerCase(), { part: SUFFIXES[suffix.toLowerCase()], client });
  };
  for (const page of set?.questionPages ?? [])
    for (const { formName, controlType, columns } of page.questions) {
      if (formName === null) continue;
      add(formName, controlType);
      for (const column of columns) if (column.formName !== null) add(questionName(formName, column.formName), column.controlType);
    }
  return roles;
}

function roleOf(name: string, controls: ReadonlyMap<string, Role>): Role | undefined {
  const known = controls.get(name) ?? (Object.hasOwn(RESERVED, name) ? RESERVED[name] : undefined);
  if (known) return known;
  const client = name.startsWith("client");
  const suffix = /_([a-z0-9]+)$/.exec(name)?.[1] ?? "";
  if (Object.hasOwn(SUFFIXES, suffix)) return { part: SUFFIXES[suffix], client };
  const clear = CLEAR_NAMES.find(([form]) => form.test(name));
  return clear && { part: clear[1], client };
}

const CLIENT_FIELDS = [
  ["phoneNo", "phone"],
  ["mobileNumber", "phone"],
  ["address1", "line"],
  ["address2", "line"],
  ["townCity", "town"],
  ["county", "county"],
  ["postcode", "postcode"],
  ["dateOfBirth", "birth"],
] as const satisfies readonly (readonly [keyof ClientDetail, Part])[];

// The known values of a case. The order is stable: the client record first, then the answers in their order.
export function knownValues({ client = {}, answers = [], set, authors = [] }: PersonalData): KnownValue[] {
  const values: KnownValue[] = [];
  const add = (role: Role, text: string) => {
    if (text !== "") values.push(...valuesOf(role, text));
  };

  const [first, last, name] = [cleanFor("first", client.firstname), cleanFor("last", client.surname), cleanFor("person", client.name)];
  values.push(...people("Client", first, last));
  const plain = (text: string) => fold(text.replace(TITLE, "")).text.trim();
  if (plain(name) !== plain(`${first} ${last}`)) add({ part: "person", client: true }, name);
  for (const [field, part] of CLIENT_FIELDS) add({ part, client: true }, cleanFor(part, client[field]));

  const controls = controlRoles(set);
  // The first name and the last name of one person come in two answers. They share the start of the name and the row.
  const pairsOfNames = new Map<string, { client: boolean; first: string; last: string }>();
  for (const { questionName: answerName, value } of answers) {
    if (value === null || value.trim() === "") continue;
    const lower = answerName.toLowerCase();
    const row = /_row#\d+$/.exec(lower)?.[0] ?? "";
    const base = lower.slice(0, lower.length - row.length);
    const role = roleOf(base, controls);
    if (!role) continue;
    if (role.part === "first" || role.part === "last") {
      const key = `${base.replace(/_?(?:first_?name|forenames?|surname|last_?name)$/, "")}${row}`;
      const one = pairsOfNames.get(key) ?? { client: role.client, first: "", last: "" };
      one[role.part] = cleanFor(role.part, value);
      pairsOfNames.set(key, one);
    } else add(role, cleanFor(role.part, value));
  }
  for (const one of pairsOfNames.values()) values.push(...people(one.client ? "Client" : "Contact", one.first, one.last));
  // The one gate for each value, from each source.
  const useful = values.filter(({ kind, text }) => isUseful(text) && (!saysNothing(text) || (/last name$/.test(kind) && TITLE_NAMES.has(plainWord(text)))));
  // The author field of a note always gets a label, so the gate has no effect on an author.
  return [...useful, ...authors.map((text): KnownValue => ({ kind: "Note author", text, rule: ruleOf(text) }))];
}
