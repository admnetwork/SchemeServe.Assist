import { FIRST_NAMES, SURNAMES } from "../synthetic/people";
import { readDate } from "./forms";
import type { PersonalKind } from "./find";

// The new values of a clean copy (slice 13 Task 43). The sources of the ranges for emails, phones, postcodes, and sort codes
// are in domain/synthetic/people.ts. The other ranges are not proven: no source here says that nobody ever gets such a number.
// So a new number can, in a rare case, belong to a real firm or person, and the page says so. The reasons for each range:
// - A National Insurance number starts with QQ. HMRC never uses the letter Q in the first two letters (NIM39110).
// - A VAT number ends with 99. Its two check digits are 97 or less.
// - An IBAN has the check digits 00. Real check digits are 02 to 98 (ISO 13616).
// - A BIC with 0 as its eighth character is a test BIC (ISO 9362).
// - A card number starts with 0, which no card network uses. A sort code starts with 00-0.
// - A company number starts with 99 or ZZ, and an FCA or charity number starts with 9. The registers
//   did not come near these numbers in 2026, as far as we know.
// - A plate and a driving licence have a Z or a month 00, which the DVLA does not use there.
// - An account number, a passport number, and a tax reference start with zeros. They have no reserved range, so this only
//   makes a real one very improbable.
// A value that the document already has is never used, so that a search of the copy finds original text only.

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const POSTCODE_LAST = "ABDEFGHJLNPQRSTUWXYZ";
const STEMS = ["Tester", "Sample", "Example", "Ficton", "Dummer", "Mocks", "Placehol", "Trial", "Speci", "Preten", "Madeup", "Inven", "Draftle", "Mocking", "Testa", "Proto"];
const ENDS = ["by", "wick", "thorpe", "bury", "fold", "worth", "holme", "more", "dale", "combe", "stead", "mere", "leigh", "croft", "den", "sett"];
const NEW_SURNAMES = [...SURNAMES, ...ENDS.flatMap((end) => STEMS.map((stem) => `${stem}${end}`))];

const MAX_TRIES = 50_000;

const pad = (value: number, size: number) => String(value).padStart(size, "0");
const fits = (value: number, size: number) => value < 10 ** size;
const lettersOf = (value: number, size: number) => Array.from({ length: size }, (_, index) => LETTERS[Math.floor(value / 26 ** (size - 1 - index)) % 26]).join("");

// The number n of a row of names: each name, then each pair of names, and so on. So the row has no end.
function nameAt(names: readonly string[], n: number): string {
  let rest = n;
  let name = names[rest % names.length]!;
  while (rest >= names.length) {
    rest = Math.floor(rest / names.length) - 1;
    name = `${names[rest % names.length]}-${name}`;
  }
  return name;
}

// The new value number n of a kind, or undefined when no value is left. n counts from 0.
const CODES: Readonly<Partial<Record<PersonalKind | "Mobile", (n: number) => string | undefined>>> = {
  Email: (n) => `contact${n + 1}@example.com`,
  Phone: (n) => (n < 2000 ? `${n < 1000 ? "01632960" : "07700900"}${pad(n % 1000, 3)}` : undefined),
  Mobile: (n) => (n < 2000 ? `${n < 1000 ? "07700900" : "01632960"}${pad(n % 1000, 3)}` : undefined),
  Postcode: (n) => {
    const [first, second, district, sector, one, two] = [n % 2, Math.floor(n / 2) % 26, Math.floor(n / 52) % 9, Math.floor(n / 468) % 9, Math.floor(n / 4212) % 20, Math.floor(n / 84_240)];
    return two < 20 ? `${"QV"[first]}${LETTERS[second]}${district + 1}${sector + 1}${POSTCODE_LAST[one]}${POSTCODE_LAST[two]}` : undefined;
  },
  "National Insurance number": (n) => `QQ${pad(n + 1, 6)}${"ABCD"[n % 4]}`,
  "Sort code": (n) => (fits(n + 1, 5) ? pad(n + 1, 6) : undefined),
  "Account number": (n) => (fits(n + 1, 6) ? pad(n + 1, 8) : undefined),
  IBAN: (n) => `GB00TEST${pad(n + 1, 14)}`,
  BIC: (n) => (n < 676 ? `TS${lettersOf(n, 2)}GBA0` : undefined),
  "Card number": (n) => (fits(n + 1, 8) ? pad(n + 1, 19) : undefined),
  "Company number": (n) => (fits(n + 1, 6) ? `99${pad(n + 1, 6)}` : undefined),
  "VAT number": (n) => (fits(n + 1, 4) ? `999${pad(n + 1, 4)}99` : undefined),
  "FCA number": (n) => (fits(n + 1, 6) ? `9${pad(n + 1, 6)}` : undefined),
  "Charity number": (n) => (fits(n + 1, 6) ? `9${pad(n + 1, 6)}` : undefined),
  "Vehicle registration": (n) => (n < 99 * 17_576 ? `ZZ${pad(99 - Math.floor(n / 17_576), 2)}${lettersOf(n, 3)}` : undefined),
  "Driving licence number": (n) => (n < 17_576 ? `99999000000ZZ${lettersOf(n, 3)}` : undefined),
  "Passport number": (n) => (fits(n + 1, 6) ? pad(n + 1, 9) : undefined),
  "Tax reference": (n) => (fits(n + 1, 8) ? pad(n + 1, 10) : undefined),
  Website: (n) => `site${n + 1}.example`,
};

// taken says if the document has a text, in small letters and with no marks.
export class MadeUpValues {
  readonly #counts = new Map<string, number>();
  readonly #used = new Set<string>();
  constructor(
    private readonly taken: { word: (plain: string) => boolean; code: (plain: string) => boolean },
    private readonly seed: number,
  ) {}

  readonly #hasTakenWord = (_: string, value: string) => value.toLowerCase().split("-").some(this.taken.word);

  // The next free value of a row. A label takes its place when the row has no more values.
  #next(row: string, make: (n: number) => string | undefined, isTaken: (plain: string, value: string) => boolean, label: string, tries = MAX_TRIES): string {
    const first = this.#counts.get(row) ?? 0;
    for (let n = first; n < first + tries; n += 1) {
      const value = make(n);
      if (value === undefined) break;
      const plain = value.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (this.#used.has(plain) || isTaken(plain, value)) continue;
      this.#counts.set(row, n + 1);
      this.#used.add(plain);
      return value;
    }
    return this.label(label);
  }

  label(name: string): string {
    const n = (this.#counts.get(`[${name}`) ?? 0) + 1;
    this.#counts.set(`[${name}`, n);
    return `[${name} ${n}]`;
  }

  // avoid is the first letter of the original name, so that an initial does not stay.
  firstName(avoid: string): string {
    const single = FIRST_NAMES.find((name) => name[0]!.toLowerCase() !== avoid && !this.#used.has(name.toLowerCase()) && !this.taken.word(name.toLowerCase()));
    if (single === undefined) return this.#next("first", (n) => nameAt(FIRST_NAMES, n + FIRST_NAMES.length), this.#hasTakenWord, "Name");
    this.#used.add(single.toLowerCase());
    return single;
  }

  surname(): string {
    return this.#next("surname", (n) => nameAt(NEW_SURNAMES, n), this.#hasTakenWord, "Name");
  }

  // The value of a kind with a fixed form, with no spaces. isMobile: the original phone is a mobile phone.
  code(kind: PersonalKind, isMobile = false): string {
    const row = kind === "Phone" && isMobile ? "Mobile" : kind;
    return this.#next(row, CODES[row] ?? (() => undefined), this.taken.code, kind);
  }

  // A reference in the form of the original: X for each letter, and a new number. The two have no group of digits in common.
  reference(original: string): string {
    const digits = original.match(/\d/g)!.length;
    const form = (n: number) => {
      // The zeros, nines, or fives before the number, so that one of them differs from the original.
      const number = String(n + 1).padStart(digits, "095"[n % 3]);
      let at = 0;
      const text = original.replace(/[\p{L}\d]/gu, (char) => (/\d/.test(char) ? number[at++]! : "X"));
      return number.length > digits ? `${text}-${n + 1}` : text;
    };
    const groups = (text: string) => (text.match(/\d+/g) ?? []).map((group) => group.replace(/^0+(?=.)/, ""));
    const old = new Set(groups(original));
    return this.#next("reference", form, (plain, value) => this.taken.code(plain) || groups(value).some((group) => old.has(group)), "Reference", 500);
  }

  // The date of birth of the same person with another day, 30 to 150 days away. So the age stays near.
  birthDate(date: string, isTaken: (date: string) => boolean): string {
    const today = Date.now();
    for (let step = 0; step < 242; step += 1) {
      const pick = (hash(`${this.seed}:${date}`) + step) % 242;
      const days = pick < 121 ? 30 + pick : -(pick - 121 + 30);
      const moved = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000);
      const text = moved.toISOString().slice(0, 10);
      if (moved.getTime() > today && Date.parse(date) <= today) continue;
      if (this.#used.has(text) || isTaken(text)) continue;
      this.#used.add(text);
      return text;
    }
    return "";
  }
}

function hash(text: string): number {
  let value = 2_166_136_261;
  for (let at = 0; at < text.length; at += 1) value = Math.imul(value ^ text.charCodeAt(at), 16_777_619) >>> 0;
  value = Math.imul(value ^ (value >>> 15), 2_246_822_507) >>> 0;
  return (value ^ (value >>> 13)) >>> 0;
}

// The letter case of the original word: all capitals, all small letters, or as the new word has it.
export function inCaseOf(original: string, text: string): string {
  const letters = original.replace(/[^\p{L}]/gu, "");
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return text.toUpperCase();
  return letters !== letters.toUpperCase() && letters === letters.toLowerCase() ? text.toLowerCase() : text;
}

// The new characters at the places of the old ones, so that spaces and marks stay. Null when the counts differ.
function fill(original: string, compact: string): string | null {
  if (original.match(/[\p{L}\d]/gu)?.length !== compact.length) return null;
  let at = 0;
  return original.replace(/[\p{L}\d]/gu, (char) => {
    const next = compact[at++]!;
    return char === char.toLowerCase() && char !== char.toUpperCase() ? next.toLowerCase() : next;
  });
}

// The new value in the writing of one place. value has no spaces.
export function writeCode(kind: PersonalKind, value: string, original: string): string {
  if (value.startsWith("[")) return value;
  const digits = original.replace(/\D/g, "").length;
  const hasLetter = /\p{L}/u.test(original);
  switch (kind) {
    case "Email":
      return value;
    case "Website": {
      const [, scheme = "", www = ""] = /^(https?:\/\/)?(www\.)?/i.exec(original)!;
      return `${scheme}${www}${value}`;
    }
    case "Phone": {
      // The second phone of a row can have its last digits only.
      if (digits < 7 && !original.includes("+")) return value.slice(-digits);
      const national = value.slice(1);
      const spaced = `${value.slice(0, 5)} ${value.slice(5)}`;
      const isPlus = original.includes("+");
      if (!isPlus && !/^\D*00/.test(original)) return fill(original, value) ?? spaced;
      const code = isPlus ? "44" : "0044";
      return (/^\D*(?:00)?44/.test(original) ? (fill(original, `${code}0${national}`) ?? fill(original, code + national)) : null) ?? `+44 ${spaced.slice(1)}`;
    }
    case "Postcode": {
      const gap = /^\s*[\p{L}\d]+?([^\p{L}\d]*)\d\p{L}{2}\s*$/u.exec(original)?.[1] ?? " ";
      return inCaseOf(original, `${value.slice(0, 3)}${gap}${value.slice(3)}`);
    }
    case "Account number":
    case "Card number":
    case "Tax reference":
      return fill(original, value.slice(-digits)) ?? value;
    case "Passport number":
      return fill(original, "Z".repeat(Math.max(0, original.replace(/[^\p{L}]/gu, "").length)) + value.slice(-digits)) ?? value;
    case "Company number":
      return hasLetter ? `ZZ${value.slice(2)}` : (fill(original, value) ?? value);
    case "VAT number": {
      const letters = hasLetter ? "GB" : "";
      return fill(original, letters + value) ?? fill(original, `${letters}${value}000`) ?? letters + value;
    }
    case "BIC":
      return fill(original, value) ?? `${value}XXX`;
    case "Vehicle registration":
      return fill(original, value) ?? inCaseOf(original, `${value.slice(0, 4)} ${value.slice(4)}`);
    default:
      return fill(original, value) ?? value;
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ordinal = (day: number) => (day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th");

// The date of a place as yyyy-MM-dd. Six digits are day, month, and year, as in the search of a date of birth.
export function dateOf(text: string): string | undefined {
  const short = /^\s*(\d{2})(\d{2})(\d{2})\s*$/.exec(text);
  return readDate(short === null ? text : `${short[1]}/${short[2]}/${short[3]}`);
}

// The date in the writing of one place. date is yyyy-MM-dd.
export function writeDate(date: string, original: string): string {
  const [year, month, day] = date.split("-") as [string, string, string];
  const parts = { y: year, m: month, d: day };
  const numbers = original.match(/\d+/g) ?? [];
  const put = (name: "y" | "m" | "d", old: string) => (name === "y" ? year.slice(-Math.max(2, old.length)) : old.length === 1 ? String(Number(parts[name])) : parts[name]);
  const isRight = (text: string) => readDate(text)?.slice(2) === date.slice(2);
  const tries: string[] = [];
  const name = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/i.exec(original)?.[0];
  if (name !== undefined) {
    const long = MONTHS[Number(month) - 1]!;
    const isLong = MONTHS.some((one) => one.toLowerCase() === name.toLowerCase());
    let at = 0;
    tries.push(
      original
        .replace(name, () => "\u0000")
        .replace(/\d+/g, (old) => put((["d", "y"] as const)[at++] ?? "y", old))
        .replace(/(\d)(st|nd|rd|th)/i, (_, digit: string, end: string) => digit + inCaseOf(end, ordinal(Number(day))))
        .replace("\u0000", inCaseOf(name, isLong ? long : long.slice(0, 3))),
    );
  } else if (numbers.length >= 3) {
    const order = numbers[0]!.length === 4 ? (["y", "m", "d"] as const) : (["d", "m", "y"] as const);
    let at = 0;
    tries.push(original.replace(/\d+/g, (old) => (at < 3 ? put(order[at++]!, old) : old)));
  } else if (numbers.length === 1) {
    const isShort = numbers[0]!.length === 6;
    if (isShort) return original.replace(/\d+/, `${day}${month}${year.slice(2)}`);
    // The order of the original: the reading that gives its date.
    const old = numbers[0]!;
    const read = readDate(original)?.replaceAll("-", "");
    tries.push(original.replace(/\d+/, read === old ? `${year}${month}${day}` : `${day}${month}${year}`));
    if (tries[0] !== original) return tries[0]!;
  }
  return tries.find(isRight) ?? `${day}/${month}/${year}`;
}
