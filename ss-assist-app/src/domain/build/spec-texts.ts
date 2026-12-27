// The compare of the texts of a specification with the texts of a build (slice 11 Task 33).

// SchemeServe and the checks of a build name no limit for an answer, so Assist has its own. A longer text is a sentence, not an
// answer.
export const MAX_OPTION_CHARS = 200;

// The words of a text in lower case, with one space between them. Punctuation has no effect.
export function plainWords(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/&/g, " and ")
    .replace(/£/g, " pound ")
    .replace(/%/g, " percent ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// The text without a note in brackets at its end.
export function withoutNote(text: string): string {
  return text.replace(/\s*\([^()]*\)\s*[?.:]?\s*$/, "");
}

// Words that many questions have, so they do not show that two questions are the same.
const COMMON = new Set("a an and any are at be been by do does did for from had has have how if in is it its of on or please that the their there this to was what when where which who will with you your".split(" "));

// The other words of a text. A plural counts as its singular.
export function contentWords(text: string): Set<string> {
  return new Set(plainWords(text).split(" ").filter((word) => word !== "" && !COMMON.has(word)).map((word) => (word.length > 3 ? word.replace(/s$/, "") : word)));
}

const sharedCount = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].filter((word) => b.has(word)).length;

// True when two texts can be the same question in other words. More than half of the words of the longer text are in both,
// or the longer text has all words of the shorter one and at most as many more. It never proves that they are the same.
export const canBeSame = (a: string, b: string): boolean => canBeSameWords(contentWords(a), contentWords(b));

// The same for the contentWords of the two texts, for a caller that compares one text many times.
export function canBeSameWords(x: ReadonlySet<string>, y: ReadonlySet<string>): boolean {
  const [short, long] = [Math.min(x.size, y.size), Math.max(x.size, y.size)];
  const shared = sharedCount(x, y);
  return shared > 0 && (shared / long > 0.5 || (shared === short && short / long >= 0.5));
}

// Words that say what kind of answer a question has. One of them alone does not show that two questions are the same.
const KIND_WORDS = new Set("number amount date name type detail table list value total".split(" "));

// True when one text has all the words of the other one, such as "Claims" and "Claims table". "Number of cats" and "Number of
// dogs" are two questions. This is more strict than canBeSame.
export const hasAllWords = (a: string, b: string): boolean => hasAllOf(countWords(a), countWords(b));

// The words that hasAllWords compares. "How many" asks for a number.
export const countWords = (text: string): Set<string> => contentWords(text.replace(/\bhow many\b/gi, "number"));

export function hasAllOf(x: ReadonlySet<string>, y: ReadonlySet<string>): boolean {
  const [short, long] = x.size <= y.size ? [x, y] : [y, x];
  return [...short].some((word) => !KIND_WORDS.has(word)) && sharedCount(short, long) === short.size;
}

// True when a longer text can ask for the question: it has more than half of the words of the question.
export function canComeFrom(question: string, source: string): boolean {
  const words = contentWords(question);
  return sharedCount(words, contentWords(source)) / Math.max(words.size, 1) > 0.5;
}

const MULTIPLES: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };

// "GBP 1,000,000", "£1,000,000", and "£1m" are one amount.
function plainAmounts(text: string): string {
  return text
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/(?:gbp|£)\s*(\d+(?:\.\d+)?)\s*(thousand|million|billion|bn|k|m)?\b/g, (_, amount: string, unit?: string) => `£${Math.round(Number(amount) * (MULTIPLES[unit ?? ""] ?? 1) * 100) / 100}`);
}

// An option in the form that the compare uses. It keeps each other sign, because "Tier 1" and "Tier 1*" are two answers.
export function optionKey(option: string): string {
  return plainAmounts(option.normalize("NFKC").toLowerCase())
    .replace(/^n\s*\/?\s*a\.?$/, "not applicable")
    .replace(/[‘’]/g, "'")
    .replace(/&/g, " and ")
    .replace(/[-‐-―]/g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.$/, "");
}

// Words of a note that gives a rule or an explanation, not a list of answers. "Mixed use" and "Display only" are answers.
// No list of words can find each explanation, so the compare also needs most of the answers in the build (isFromNote).
const PROSE = /\b(used|only (?:if|when|where|for)|usually|triggers?|refer(s|red|rals?)?|declined?|if|when|where|unless|required?|must|should|may|shown?|applies|depends)\b/i;
const LABELLED = /\b(?:options|values|choices|answers|one of|choose from|select from)\s*:\s*(.+?)(?:\.\s|\.?$)/is;

// The parts of the text between the separators that are not in brackets. A comma between two digits is part of a number.
function splitOutsideBrackets(text: string, separator: "," | ";"): string[] {
  const parts = [""];
  let depth = 0;
  for (const [index, letter] of [...text].entries()) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    const isNumber = letter === "," && /^\d,\d{3}(?!\d)/.test([...text].slice(index - 1, index + 5).join(""));
    if (letter === separator && depth <= 0 && !isNumber) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts;
}

// The answers of a list with line ends, semicolons, or commas. The result is null when the text is not a certain list: it
// has one part only, or "B or C" at its end can be one answer or two.
export function readList(text: string): string[] | null {
  const source = text.trim().replace(/\.$/, "");
  const lines = source.split("\n");
  const byComma = lines.length === 1 && !source.includes(";");
  const raw = lines.length > 1 ? lines.map((line) => line.replace(/^\s*[-*•]\s+/, "").replace(/[,;]\s*$/, "")) : splitOutsideBrackets(source, byComma ? "," : ";");
  const parts = raw.map((part) => part.trim()).filter((part) => part !== "");
  if (parts.length < 2) return null;
  const last = parts.at(-1)!;
  const plainLast = last.replace(/^(or|and)\s+/i, "");
  if (byComma && plainLast === last && /\s(or|and)\s/i.test(last)) return null;
  return [...parts.slice(0, -1), plainLast];
}

// The answers that a note lists, or null when the note is not a certain list of answers.
export function listInNote(note: string): string[] | null {
  return answersInNote(note)?.answers ?? null;
}

// The answers of a cell.
// - isOpen: the list ends with "etc.", so a build can have more answers.
// - isFromNote: the notes have the list with no label, or the cell of the type has only one option, so it can also be an explanation.
export type AnswerList = { answers: string[]; isOpen?: true; isFromNote?: true };

// A cell that says where the answers are, or that gives examples.
const POINTER = /^(see|refer to|as per|per|from|use|taken from|look ?up|e\.?g\.?|for example|such as|including)\b|\b(appendix|annex)\b/i;
const OPEN_END = /(?:^|[\s,;]+)(?:etc\.?|and so on|and others|…|\.{3})$/i;

// The answers of a cell that holds only the answers, such as a cell of an options column.
export function readAnswers(cell: string): AnswerList | null {
  if (POINTER.test(cell.trim())) return null;
  const text = cell.trim().replace(OPEN_END, "").trim();
  // A question with one answer makes no sense, so "Freehold / Leasehold" is two. "Wire/curly" can be one.
  const bySlash = /[,;\n]/.test(text) ? [] : text.split(/\s+\/\s+/);
  const yesNo = /^(yes)\s*\/\s*(no)$/i.exec(text);
  const answers = yesNo !== null ? [yesNo[1]!, yesNo[2]!] : bySlash.length > 1 ? bySlash.map((part) => part.trim()) : readList(text);
  return answers === null ? null : { answers, ...(text === cell.trim() ? {} : { isOpen: true as const }) };
}

// Words that say something about the list and are no option of it, such as "one answer only", "searchable", and "to be confirmed".
const ABOUT_LIST = /\b(?:lists?|options?|answers?|choices?|values?|select\w*|single|multiple|pick|choose|only|above|below|following|follows?|attached|separate(?:ly)?|suppl(?:y|ied)|provided?|confirm(?:ed)?|tb[acd]|later|agreed?|same as|default|search\w*|optional|mandatory|max(?:imum)?|up to|sorted|alphabetical|depend\w*|n\/a)\b/i;
const MAX_ONE_WORDS = 8;

// The one option of a cell that has the type and then an option, such as "Dropdown: Standard". The words can still be the name of a list, so
// isFromNote makes a difference from the build a doubt and not a fault. The result is null for words that can be a note or two options.
export function oneAnswer(cell: string): AnswerList | null {
  const text = cell.trim();
  const isUnclear = text === "" || POINTER.test(text) || PROSE.test(text) || ABOUT_LIST.test(text) || OPEN_END.test(text) || /[;\n:?!]|\p{L}\/\p{L}|\s\/\s|\bor\b|[.]\s|,(?!\d{3})/iu.test(text);
  return isUnclear || text.split(/\s+/).length > MAX_ONE_WORDS ? null : { answers: [text], isFromNote: true };
}

export function answersInNote(note: string): AnswerList | null {
  const labelled = LABELLED.exec(note);
  if (labelled !== null) return readAnswers(labelled[1]!);
  if (PROSE.test(note) || /[.!?]\s+\S/.test(note)) return null;
  const list = readAnswers(note);
  return list === null ? null : { ...list, isFromNote: true };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
const NOT_WORD = String.raw`(?![\p{L}\p{N}]|\.\p{N})`;
const REF_LIST = String.raw`(?:\p{L}{0,3}\d+(?:\.\d+)*)`;

// The sentence with "@" in the place of the question, or null when the sentence does not name the question. A reference
// needs a letter or two dots, because a number can have another meaning. With one dot, it must start the sentence. A text of one word needs quotation marks.
function withMark({ ref, text }: { ref: string | null; text: string }, sentence: string): string | null {
  const refParts = /^(.*?)(\d+)$/.exec(ref ?? "");
  let marked = sentence.replace(/["“”]/g, '"');
  if (refParts !== null) {
    const [, lead, last] = refParts;
    // "Q7-Q9", "Q7 to Q9", and "Q7 to 9" also name Q8.
    const range = new RegExp(String.raw`(?<![\p{L}\p{N}.])${escaped(lead!)}(\d+)\s*(?:-|–|—|to|through)\s*(?:${escaped(lead!)})?(\d+)${NOT_WORD}`, "giu");
    if (lead !== "") marked = marked.replace(range, (all, from: string, to: string) => (Number(from) <= Number(last) && Number(last) <= Number(to) ? "@" : all));
  }
  if (ref !== null && (/\p{L}.*\d/u.test(ref) || /^\d+(\.\d+){2,}$/.test(ref))) marked = marked.replace(new RegExp(String.raw`(?<![\p{L}\p{N}.])${escaped(ref)}${NOT_WORD}`, "giu"), "@");
  if (ref !== null && /^\d+\.\d+$/.test(ref)) marked = marked.replace(new RegExp(String.raw`^${escaped(ref)}${NOT_WORD}`, "u"), "@");
  const words = withoutNote(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  const body = words.map(escaped).join(String.raw`[^\p{L}\p{N}]+`);
  if (words.length > 1) marked = marked.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${body}(?![\p{L}\p{N}])\??`, "giu"), "@");
  if (words.length === 1) marked = marked.replace(new RegExp(String.raw`["'‘]${body}\??["'’]`, "giu"), "@");
  if (!marked.includes("@")) return null;
  return marked.replace(/"@"/g, "@").replace(/@(?:\s*[-–:,(]?\s*@\)?)+/g, "@");
}

const ABSENT = String.raw`(?:left out|omitted|skipped|excluded|dropped|not (?:been )?(?:built|added|included|created|asked))`;
// What can follow, so that "is left out of the rating" is not enough.
const STOP = String.raw`(?=\s*(?:$|[.,;:!?(–-])|\s+(?:because|since|here|on purpose|from (?:this|the) (?:page|build|section|question set))\b)`;
const CALCULATED = String.raw`(?=\s*(?:$|[.,;:!?(–-])|\s+(?:by|from|in|because|since|as)\b)`;
const THE = String.raw`(?:(?:the|a|an|question|questions|field|column)\s+)*`;
const SUBJECT = String.raw`^(?:[^@]*[,:]\s*|(?:and|but|so)\s+)?${THE}(?:${REF_LIST}\s*(?:,|and|&)\s*(?:and\s+)?)*@(?:\s*\([^)]*\))?(?:\s*(?:,|and|&)\s*(?:and\s+)?${REF_LIST})*(?:\s+(?:question|field))?`;
const KNOWN = String.raw`schemeserve (?:(?:already )?(?:knows|fills)|already (?:has|holds|gives|asks))`;
const LEFT_OUT = [
  String.raw`${SUBJECT}\s+(?:is|are|was|were|has been|have been)\s+(?:deliberately |therefore |also )?${ABSENT}${STOP}`,
  String.raw`${SUBJECT}\s+(?:is|are)\s+(?:calculated|derived)(?![^@]*\bbuil[dt]\b)${CALCULATED}`,
  String.raw`${SUBJECT}\s+(?:gives?|makes?)\s+no (?:change|question|field)\b`,
  String.raw`${SUBJECT}\s*(?::|-|–|—)\s*(?:${ABSENT}${STOP}|${KNOWN}\b)`,
  String.raw`^(?:i|we)\s+(?:(?:have |deliberately )?(?:left out|omitted|skipped|excluded)|(?:did not|didn't|have not|haven't)\s+(?:build|built|add|added|include|included|create|created|ask|asked))\s+${THE}@${STOP}`,
].map((source) => new RegExp(source, "iu"));
// A preposition before the question makes it a part of something else, such as "The condition of @ is not built".
const ABOUT_PART = /\b(of|on|for|about|with|in|if|when)\b[^@,:]*[,:]?[^@]*@/i;

// A sentence such as "a table cannot hold a table inside a row". It is true, but the question then has another form (rule 10 in build-page.ts), so
// it is no reason to leave the question out.
const CANNOT = /\b(?:cannot|can ?not|can['\u2019]t|impossible|(?:not|no) (?:possible|allowed|supported?|able))\b/i;
const TABLE_IN_TABLE = /\bnested\s+(?:tables?|grids?|lists?)\b|\b(?:tables?|grids?)\b[^.;]*\b(?:in|inside|within|holds?|contains?|includes?|have|has|nested)\b[^.;]*\b(?:tables?|grids?|rows?)\b/i;
export const isTableInRow = (reason: string): boolean => CANNOT.test(reason) && TABLE_IN_TABLE.test(reason);

// The sentence of a reason that names the question. isLeftOut is true only when the sentence clearly says that the
// question is not built. A sentence can also be about a referral, a condition, or an option of the question.
export function statementFor(question: { ref: string | null; text: string }, reason: string): { text: string; isLeftOut: boolean } | null {
  const sentences = reason.split(/(?<=[.;!?])\s+|\n/).map((sentence) => sentence.trim());
  const named = sentences.flatMap((text, index) => {
    const marked = withMark(question, text);
    if (marked === null) return [];
    const next = sentences[index + 1] ?? "";
    if (!ABOUT_PART.test(marked) && LEFT_OUT.some((pattern) => pattern.test(marked))) return [{ text, isLeftOut: true }];
    // "Q1-Q3 ask for the broker. SchemeServe knows them."
    const isKnown = /^@/.test(marked) && new RegExp(String.raw`^${KNOWN} (?:it|them|this|these)\b`, "i").test(next);
    return [isKnown ? { text: `${text} ${next}`, isLeftOut: true } : { text, isLeftOut: false }];
  });
  return named.find(({ isLeftOut }) => isLeftOut) ?? named[0] ?? null;
}
