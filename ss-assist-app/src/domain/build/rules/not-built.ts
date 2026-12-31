import { specOutline } from "../spec-rule-text";
import { headingText, ownTitle, START_TITLE, type SpecSection } from "../spec-sections";
import { specUnits, type SpecUnit } from "./units";

// The parts of a specification that ask no question (slice 18 Task 2). The review of the rules reads them after the build, and the bundle
// has their rules, warnings, and endorsements. Code finds the referral rules, the decline rules, the warnings,
// and the endorsements by the headings of the specification, so the plan page can name them with their counts. A heading that code
// cannot place is in no part, and the page then shows its section in the normal list.

export const PART_KINDS = ["referral", "decline", "warning", "endorsement"] as const;
export type PartKind = (typeof PART_KINDS)[number];

// A part has more than one kind when one heading names them, such as "Referral and decline rules". rows and items count the
// rows of the tables and the items of the lists. A row that is only a title of other rows does not count. Both are 0 for a part with paragraphs only, such as a PDF gives.
export type NotBuiltPart = { kinds: PartKind[]; rows: number; items: number; sectionIds: string[] };

// noBuild has the ids of the sections that probably ask for nothing. Code cannot be sure, so the page says "probably".
export type NotBuilt = { parts: NotBuiltPart[]; noBuild: string[] };

const KIND_WORDS: Readonly<Record<PartKind, RegExp>> = {
  referral: /\b(refer|refers|referred|referrals?|referable)\b/,
  decline: /\b(declin(e|es|ed|able)|declinatures?)\b/,
  warning: /\bwarnings?\b/,
  endorsement: /\bendorsements?\b/,
};
// A form that can also be about the past of the client, such as "Declined".
const PAST_FORMS = /\b(declined|referred)\b/;
// The words for a rule or its text.
const RULE_WORDS = /\b(rules?|criteria|triggers?|risks?|conditions?|reasons?|points?|matrix|limits?|lists?|tables?|schedules?|wordings?|library|texts?|messages?|clauses?|actions?|thresholds?)\b/g;
const FILL_WORDS = /\b(the|an?|of|for|to|if|on|by|with|when|in|scheme|policy|underwriting|underwriters?|automatic|validation|standard|general|apply|applicable|we|soft|hard|mandatory|special)\b/g;
// Words that code knows only beside a rule word: "Broker referral rules" are rules, but "Broker referrals" can be about the client.
const SUBJECT_WORDS = /\b(property|properties|brokers?|auto)\b/g;
// A heading that names no subject of its own, so it can only be about the heading above it.
const NO_SUBJECT = /^((the|and|or|of|for|rules?|criteria|triggers?|wordings?|texts?|messages?|clauses?|actions?|thresholds?|lists?|tables?)\b[\s,&/]*)+$/;
const JOINS = /\s*(?:,|&|\/|\band\b|\bor\b)\s*/;

// The number of a heading: "7.1 ", "VII. ", "Section 7: ", or "Appendix B - ".
const NUMBER = /^(?:\d[\d.]*\s+|[IVXLC]+[.)]\s+)?(?:(?:appendix|annex|section|part|APPENDIX|ANNEX|SECTION|PART|Appendix|Annex|Section|Part)\s+(?:\d[\d.]*|[A-Za-z]|[IVXLC]+)(?:\s*[-:.)\u2013\u2014]\s*|\s+))?/;
const hasNumber = (title: string) => NUMBER.exec(title)![0] !== "";
const plainTitle = (title: string) => title.replace(NUMBER, "").replace(/[*_]/g, "").trim().toLowerCase();

// The kinds that a heading names. Code must know each word of the heading, because one other word can make it a section of
// questions: "Existing endorsements", "Optional endorsements", or the "Endorsement codes" of a driving licence. Each part of a
// heading with "and" must have a word for a kind or a rule: "Policy and endorsements" can hold questions. Other headings have no kind.
function kindsOf(title: string): PartKind[] {
  const plain = plainTitle(title);
  const found = PART_KINDS.filter((kind) => KIND_WORDS[kind].test(plain));
  const isKnown = plain.split(JOINS).every((words) => {
    const hasRule = words.search(RULE_WORDS) !== -1;
    const known = found.reduce((left, kind) => left.replace(new RegExp(KIND_WORDS[kind], "g"), ""), words).replace(FILL_WORDS, "").replace(RULE_WORDS, "");
    const rest = hasRule ? known.replace(SUBJECT_WORDS, "") : known;
    return !/[\p{L}\p{N}?]/u.test(rest) && (hasRule || (!PAST_FORMS.test(words) && found.some((kind) => KIND_WORDS[kind].test(words))));
  });
  return isKnown ? found : [];
}

// A model or code made the title, so the text must have the words of each kind too. A section that also asks a question stays in the normal
// list, because the person must see it there.
const ASKS_QUESTION = /\?|\b(asks?|tell us|needs? to know|we (also )?(need|want|must have|collect|record))\b/i;
const madeKinds = ({ title, text }: SpecSection): PartKind[] => (ASKS_QUESTION.test(text) ? [] : kindsOf(title).filter((kind) => KIND_WORDS[kind].test(text.toLowerCase())));

// The headings of a section that asks for nothing. The list is short, because a wrong one hides a section that the person needs.
// "Contents" is not here: it is also a cover.
const NO_BUILD_TITLE = /^(purpose|introduction|(purpose of|introduction to|about) (this|the) (document|specification|spec|scheme|product))$/;
// The words of a rule, or of something to ask. A number can be a limit.
const ASK_WORDS = /\d|\b(refer(s|red|rals?)?|declin\w*|warn\w*|must|shall|should|needs?|needed|required?|ask(s|ed)?|questions? (is|are)|capture[sd]?|collect(s|ed)?|enter(s|ed)?|provide[sd]?|confirm(s|ed)?|check(s|ed)?|exclud\w*|accept\w*|unacceptable|cannot|never|only|unless|if|each|every|any|all)\b/i;
// "It describes which risks should refer" says what the document holds. It is not a rule.
const ABOUT_DOCUMENT = /^\s*(it|(this|the) (document|specification|spec)) (describes|sets out|explains|outlines)\b/i;
const INDIRECT = /\b(what|which|how|when|whether)\b[^,;]*/gi;
// A shorter line that is not the last one of its paragraph can be an item of a list or a field of a form.
const MIN_LINE = 50;

function asksForNothing(paragraph: string): boolean {
  const lines = paragraph.trim().split("\n").map((line) => line.trim());
  const sentences = lines.join(" ").split(/(?<=\.)\s+/);
  return lines.at(-1)!.endsWith(".") && lines.slice(0, -1).every((line) => line.length >= MIN_LINE) && !paragraph.includes("?") && !sentences.some((sentence) => ASK_WORDS.test(ABOUT_DOCUMENT.test(sentence) ? sentence.replace(INDIRECT, "") : sentence));
}

// The rows that can be a rule. A row with only its first cell is a title when the next row of its table has more cells.
function countRows(units: readonly SpecUnit[]): number {
  const filled = ({ cells }: SpecUnit) => cells.filter((cell) => /[\p{L}\p{N}]/u.test(cell)).length;
  return units.filter((unit, index) => {
    const next = units[index + 1];
    const isTitle = unit.cells.length > 1 && filled(unit) === 1 && unit.cells[0] !== "" && next?.source === "row" && next.header.join("|") === unit.header.join("|") && filled(next) > 1;
    return unit.source === "row" && !isTitle;
  }).length;
}

export function notBuilt(sections: readonly SpecSection[]): NotBuilt {
  const { units } = specUnits(sections);
  const outline = specOutline(sections);
  const inside = sections.map(({ id }) => units.filter(({ sectionId }) => sectionId === id));
  // The title of the document is the first heading, with no number and with sections under it. It says nothing about them.
  const first = sections.findIndex(({ title }) => title !== START_TITLE);
  const isDocumentTitle = first !== -1 && !hasNumber(sections[first]!.title) && first + 1 < sections.length && outline.parents(first + 1).includes(first);
  const own = sections.map((section, index) => (isDocumentTitle && index === first ? [] : section.isMadeTitle ? madeKinds(section) : kindsOf(section.title)));
  // A section takes the kinds of the heading above it only when its own heading names no subject, such as "8.1 Triggers".
  const placed = own.map((kinds, index) => {
    const parent = kinds.length === 0 && NO_SUBJECT.test(plainTitle(sections[index]!.title)) ? outline.parents(index)[0] : undefined;
    return parent === undefined ? kinds : own[parent]!;
  });

  const parts = new Map<string, NotBuiltPart>();
  sections.forEach(({ id }, index) => {
    const kinds = placed[index]!;
    if (kinds.length === 0) return;
    const part = parts.get(kinds.join()) ?? { kinds, rows: 0, items: 0, sectionIds: [] };
    const items = inside[index]!.filter(({ source }) => source === "item").length;
    parts.set(kinds.join(), { ...part, rows: part.rows + countRows(inside[index]!), items: part.items + items, sectionIds: [...part.sectionIds, id] });
  });
  const orderOf = ({ kinds }: NotBuiltPart) => PART_KINDS.indexOf(kinds[0]!) * 10 + kinds.length;

  // A row or an item can ask for something, so only paragraphs can need no build.
  const isProse = (index: number) => {
    const paragraphs = inside[index]!.filter(({ text }) => headingText(text) !== ownTitle(sections[index]!));
    return paragraphs.length > 0 && paragraphs.every(({ source, text }) => source === "text" && asksForNothing(text));
  };
  const noBuild = sections.filter(({ title }, index) => placed[index]!.length === 0 && NO_BUILD_TITLE.test(plainTitle(title)) && isProse(index));
  return { parts: [...parts.values()].sort((a, b) => orderOf(a) - orderOf(b)), noBuild: noBuild.map(({ id }) => id) };
}
