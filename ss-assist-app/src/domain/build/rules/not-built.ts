import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { specUnits } from "./units";

// What a specification build does not build yet (slice 18 Task 2). Code finds the referral rules, the decline rules, the warnings,
// and the endorsements by the headings of the specification, so the plan page can name them with their counts. A heading that code
// cannot place is in no part, and the page then shows its section in the normal list.

export const PART_KINDS = ["referral", "decline", "warning", "endorsement"] as const;
export type PartKind = (typeof PART_KINDS)[number];

// A part has more than one kind when one heading names them, such as "Referral and decline rules". rows and items count the
// rows of the tables and the items of the lists. Both are 0 for a part with paragraphs only, such as a PDF gives.
export type NotBuiltPart = { kinds: PartKind[]; rows: number; items: number; sectionIds: string[] };

// noBuild has the ids of the sections that ask for nothing.
export type NotBuilt = { parts: NotBuiltPart[]; noBuild: string[] };

const KIND_WORDS: Readonly<Record<PartKind, { any: RegExp; plural: RegExp }>> = {
  referral: { any: /\b(refer|refers|referred|referrals?|referable)\b/, plural: /\breferrals\b/ },
  decline: { any: /\b(declin(e|es|ed|able)|declinatures?)\b/, plural: /\b(declines|declinatures)\b/ },
  warning: { any: /\bwarnings?\b/, plural: /\bwarnings\b/ },
  endorsement: { any: /\bendorsements?\b/, plural: /\bendorsements\b/ },
};
// The words for a rule or its text.
const RULE_WORDS = /\b(rules?|criteria|triggers?|risks?|conditions?|reasons?|points?|matrix|limits?|lists?|tables?|schedules?|wordings?|library|texts?|messages?|clauses?)\b/;
const FILL_WORDS = /\b(the|an?|of|for|to|if|on|by|with|when|in|scheme|policy|underwriting|underwriters?|automatic|validation|standard)\b/g;
// The heading is about questions, tests, or the past of the client, or it uses the word with another meaning.
const OTHER_MEANING = /\?|\b(questions?|history|previous(ly)?|prior|past|flood|weather|storm|mid[- ]?term|mta|tests?|testing|scenarios?|(other|another|last) insurers?)\b/;
const JOINS = /\s*(?:,|&|\/|\band\b|\bor\b)\s*/;

const plainTitle = (title: string) => title.replace(/^\d[\d.]*\s+/, "").replace(/[*_]/g, "").trim().toLowerCase();

// The kinds that a heading names, an empty list for a heading with none, or null for a heading that has another meaning. Each part of
// a heading with "and" must be about rules: "Cover sections and endorsements" can hold questions, so it has no kind.
function kindsOf(title: string): PartKind[] | null {
  const plain = plainTitle(title);
  if (OTHER_MEANING.test(plain)) return null;
  const found = new Set<PartKind>();
  for (const words of plain.split(JOINS).filter((part) => part !== "")) {
    const kinds = PART_KINDS.filter((kind) => KIND_WORDS[kind].any.test(words));
    const rest = kinds.reduce((left, kind) => left.replace(new RegExp(KIND_WORDS[kind].any, "g"), ""), words).replace(FILL_WORDS, "");
    const isBare = !/[\p{L}\p{N}]/u.test(rest.replace(new RegExp(RULE_WORDS, "g"), ""));
    const isKind = kinds.length > 0 && (isBare || RULE_WORDS.test(rest) || kinds.some((kind) => KIND_WORDS[kind].plural.test(words)));
    if (!isKind && !isBare) return [];
    for (const kind of kinds) found.add(kind);
  }
  return PART_KINDS.filter((kind) => found.has(kind));
}

// The headings of a section that asks for nothing. The list is short, because a wrong one hides a section that the person needs.
// "Contents" is not here: it is also a cover.
const NO_BUILD_TITLE = /^(purpose|introduction|(purpose of|introduction to|about) (this|the) (document|specification|spec|scheme|product))$/;

export function notBuilt(sections: readonly SpecSection[]): NotBuilt {
  const { units } = specUnits(sections);
  const outline = specOutline(sections);
  const own = sections.map(({ title }) => kindsOf(title));
  // A section with no such word takes the kinds of the nearest heading above it that has them.
  const placed = own.map((kinds, index) => (kinds === null ? [] : ([kinds, ...outline.parents(index).map((parent) => own[parent]!)].find((one) => one === null || one.length > 0) ?? [])));

  const parts = new Map<string, NotBuiltPart>();
  sections.forEach(({ id }, index) => {
    const kinds = placed[index]!;
    if (kinds.length === 0) return;
    const part = parts.get(kinds.join()) ?? { kinds, rows: 0, items: 0, sectionIds: [] };
    const count = (source: "row" | "item") => units.filter((unit) => unit.sectionId === id && unit.source === source).length;
    parts.set(kinds.join(), { ...part, rows: part.rows + count("row"), items: part.items + count("item"), sectionIds: [...part.sectionIds, id] });
  });
  const orderOf = ({ kinds }: NotBuiltPart) => PART_KINDS.indexOf(kinds[0]!) * 10 + kinds.length;

  // A question, a row, or an item can ask for something, so only paragraphs with no "?" need no build.
  const isProse = ({ id, title, text }: SpecSection) => {
    const inside = units.filter(({ sectionId }) => sectionId === id);
    return inside.some(({ text: words }) => !words.includes(title)) && inside.every(({ source }) => source === "text") && !text.includes("?");
  };
  const noBuild = sections.filter((section, index) => placed[index]!.length === 0 && NO_BUILD_TITLE.test(plainTitle(section.title)) && isProse(section));
  return { parts: [...parts.values()].sort((a, b) => orderOf(a) - orderOf(b)), noBuild: noBuild.map(({ id }) => id) };
}
