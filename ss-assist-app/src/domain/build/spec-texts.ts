// The compare of the texts of a specification with the texts of a build (slice 11 Task 33).

// The words of a text in lower case, with one space between them. Punctuation has no effect.
export function plainWords(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['‘’]/g, "")
    .replace(/&/g, " and ")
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
export function canBeSame(a: string, b: string): boolean {
  const [x, y] = [contentWords(a), contentWords(b)];
  const [short, long] = [Math.min(x.size, y.size), Math.max(x.size, y.size)];
  const shared = sharedCount(x, y);
  return shared > 0 && (shared / long > 0.5 || (shared === short && short / long >= 0.5));
}

// True when a longer text can ask for the question: it has more than half of the words of the question.
export function canComeFrom(question: string, source: string): boolean {
  const words = contentWords(question);
  return sharedCount(words, contentWords(source)) / Math.max(words.size, 1) > 0.5;
}

// An option in the form that the compare uses. It keeps each other sign, because "Tier 1" and "Tier 1*" are two answers.
export function optionKey(option: string): string {
  return option
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/&/g, " and ")
    .replace(/[-‐-―]/g, " ")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.$/, "");
}

// Words of a note that gives a rule or an explanation, not a list of answers. "Mixed use" and "Display only" are answers.
const PROSE = /\b(used|only (?:if|when|where|for)|usually|triggers?|refer(s|red|rals?)?|declined?|if|when|where|unless|required?|must|should|may|shown?|applies|depends)\b/i;
const LABELLED = /\b(?:options|values|choices|answers|one of|choose from|select from)\s*:\s*(.+?)(?:\.\s|\.?$)/is;

// The parts of the text between the separators that are not in brackets. A comma between two digits is part of a number.
function splitOutsideBrackets(text: string, separator: "," | ";"): string[] {
  const parts = [""];
  let depth = 0;
  for (const [index, letter] of [...text].entries()) {
    if (letter === "(") depth += 1;
    if (letter === ")") depth -= 1;
    const isNumber = letter === "," && /\d,\d/.test([...text].slice(index - 1, index + 2).join(""));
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
  const labelled = LABELLED.exec(note);
  if (labelled !== null) return readList(labelled[1]!);
  return PROSE.test(note) || /[.!?]\s+\S/.test(note) ? null : readList(note);
}
