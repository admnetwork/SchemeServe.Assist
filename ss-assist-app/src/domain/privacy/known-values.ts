import type { ClientDetail } from "../case/clients";
import { compositeSuffixes, parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { questionName } from "../quote/proposed-client";
import type { CaseAnswer } from "../rule-test/case";
import { isCommonWord } from "./common-words";
import { fold } from "./fold";
import { phoneDigits, readDate } from "./forms";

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
}>;

type Who = "Client" | "Contact";
type Part = "title" | "first" | "last" | "person" | "company" | "line" | "town" | "county" | "postcode" | "address" | "phone" | "email" | "birth";
type Role = Readonly<{ part: Part; client: boolean }>;

const clean = (text: unknown): string => (typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "");
// An address keeps its lines, so that code can read each line alone.
const cleanFor = (part: Part, text: unknown): string => clean(typeof text === "string" && (part === "address" || part === "line") ? text.replace(/[\r\n]+/g, ", ") : text);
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
  /\d|&|\b(?:ltd|limited|plc|llp|llc|inc|cic|cio|lp|co|company|group|holdings|partners|partnership|trading|services|sons|association|society|club|trust|council|charity|school|academy|properties|estates|developments|construction|t\/a)\b/i;

function company(name: string): KnownValue[] {
  if (name === "") return [];
  const short = name.replace(COMPANY_END, "");
  const pairs = (text: string) => [text, text.replace(/ ?& ?/g, " and "), text.replace(/ and /gi, " & ")];
  const several = wordsOf(short).length > 1;
  const also = several ? [...pairs(name), ...pairs(short), ...pairs(`${short} Limited`), ...pairs(`${short} Ltd`)] : [`${short} Limited`, `${short} Ltd`];
  const values: KnownValue[] = [{ kind: "Client company", text: name, also: [...new Set(also)].filter((text) => text !== name), rule: ruleOf(name) }];
  // The first word alone, such as "Heron", can also be a word of plain English, so it counts as a name only.
  const first = short.split(" ")[0].replace(/[^\p{L}\d]+$/u, "");
  if (first !== name && first.length > 2 && !isCommon(first)) values.push({ kind: "Client company", text: first, rule: "name" });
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
    const pieces = piecesOf(whole);
    // "O'Mockley" also gives "Mockley".
    const tails = pieces.flatMap((piece) => /^\p{L}{1,2}['`´‘’]([\p{L}\p{M}]{3,})$/u.exec(piece)?.[1] ?? []);
    for (const text of new Set([whole, ...pieces, ...tails])) if (text !== "") values.push({ kind, text, rule: ruleOf(text) });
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

// Two people or more in one text, such as "Zeb and Wilma Fakenham". A person with no last name has the last name of the last one.
function couple(who: Who, names: readonly string[]): KnownValue[] {
  const values = onePerson(who, names[names.length - 1]);
  const last = values.find(({ kind }) => kind === `${who} last name`)?.text ?? "";
  for (const name of names.slice(0, -1)) values.push(...(/^\S+$|\s\S\.?$/.test(name) ? person(who, name, last) : onePerson(who, name)));
  return values;
}

// A name in one text. It can be a company, and then its words are not the names of a person.
function wholeName(who: Who, name: string): KnownValue[] {
  const names = name.split(/ ?(?:&|\+|\/|\band\b) ?/i).map(withoutTitle).filter((text) => text !== "");
  if (names.length === 0) return [];
  const hasTitle = TITLE.test(name);
  if (!hasTitle && COMPANY.test(name.replaceAll("&", " "))) return company(name);
  const parts = names.map((text) => text.split(/ ?, ?/).filter((part) => part !== ""));
  if (parts.every((part) => part.length < 2)) {
    if (names.length === 1) return onePerson(who, names[0]);
    // "Quill & Feather" is a company or two people. Code knows both.
    return [...couple(who, names), ...(hasTitle || !name.includes("&") ? [] : company(name))];
  }
  // "Mockley, John and Jane" has the last name first. Each other list gives one name in each part.
  const [[last, first, ...more], ...others] = parts;
  const isTurned = first !== undefined && more.length === 0 && others.every((part) => part.length === 1) && (!last.includes(" ") || PARTICLES.has(last.split(" ")[0].toLowerCase()));
  if (isTurned) return [first, ...others.map(([part]) => part)].flatMap((part) => person(who, withoutTitle(part), last));
  return parts.flat().flatMap((part) => onePerson(who, withoutTitle(part)));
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

// A line and each part of it that a person can write alone: "Flat 2 14 Willow Lane" also gives "14 Willow Lane".
function partsOf(line: string): string[] {
  const parts = new Set<string>();
  const add = (text: string) => {
    const part = text.replace(/^[ ,;/-]+|[ ,;]+$/g, "");
    if (part === "" || parts.has(part)) return;
    parts.add(part);
    for (const piece of part.split(/[,;]/)) add(piece);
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
  const always = (kind: LabelKind, value = text): KnownValue[] => [{ kind, text: value, rule: "always" }];
  switch (part) {
    case "title":
      return [];
    case "first":
      return person(who, text, "");
    case "last":
      return person(who, "", text);
    case "person":
      return wholeName(who, text);
    case "company":
      return company(text);
    case "line":
    case "address":
      return addressLine(client, text);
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
export function knownValues({ client = {}, answers = [], set }: PersonalData): KnownValue[] {
  const values: KnownValue[] = [];
  const add = (role: Role, text: string) => {
    if (text !== "") values.push(...valuesOf(role, text));
  };

  const [first, last, name] = [clean(client.firstname), clean(client.surname), clean(client.name)];
  values.push(...person("Client", first, last));
  const plain = (text: string) => fold(text.replace(TITLE, "")).text.trim();
  if (plain(name) !== plain(`${first} ${last}`)) values.push(...wholeName("Client", name));
  for (const [field, part] of CLIENT_FIELDS) add({ part, client: true }, cleanFor(part, client[field]));

  const controls = controlRoles(set);
  // The first name and the last name of one person come in two answers. They share the start of the name and the row.
  const people = new Map<string, { client: boolean; first: string; last: string }>();
  for (const { questionName: answerName, value } of answers) {
    if (value === null || value.trim() === "") continue;
    const lower = answerName.toLowerCase();
    const row = /_row#\d+$/.exec(lower)?.[0] ?? "";
    const base = lower.slice(0, lower.length - row.length);
    const role = roleOf(base, controls);
    if (!role) continue;
    if (role.part === "first" || role.part === "last") {
      const key = `${base.replace(/_?(?:first_?name|forenames?|surname|last_?name)$/, "")}${row}`;
      const one = people.get(key) ?? { client: role.client, first: "", last: "" };
      one[role.part] = clean(value);
      people.set(key, one);
    } else add(role, cleanFor(role.part, value));
  }
  for (const one of people.values()) values.push(...person(one.client ? "Client" : "Contact", one.first, one.last));
  return values.filter(({ text }) => isUseful(text));
}
