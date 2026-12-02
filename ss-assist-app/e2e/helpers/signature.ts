// The decision signature of the e2e tests (slice 5 Task 27, spec "The decision signature"). Code reads it from the copy
// of the facts review (reviewText in src/ui/ingest/review-text.ts), so the signature follows what the person sees.
// The signature leaves out the decision numbers, the durations, the Clef score, and the free text of the model, such as
// a conversion, a question, a reason, or a note. Values stay. Each list has a stable sort.
// The parser knows each kind of line of the copy. It refuses a line that it cannot read, with the line number and the
// line. It never skips a line in silence. The error holds the line, so it can hold case data of the real corpus. Show
// it only in a local test report.

// The source of the value of an open decision, as the copy marks it.
export type ValueSource = "code" | "clef" | "convention" | "model" | "none";

// Who gave the value of a closed decision, as the Done group marks it.
export type DoneSource = "person" | "clef" | "convention" | "code";

export type SignatureAnswer = { name: string; value: string; state: string };

// choices is the line "Values of the facts" of a conflict, else null. facts holds the quotes of the decision.
export type SignatureDecision = { kind: string; name: string; state: string; value: string | null; source: ValueSource; facts: string[]; choices: string | null; answers: SignatureAnswer[] };

export type SignatureDone = { name: string; value: string; source: DoneSource; answers: SignatureAnswer[] };

// A mapped fact of the review: the question name, the value that goes to the question, and the quote.
export type SignatureBodyAnswer = { question: string; value: string; quote: string };

// A file or a page that Assist did not read. page is null for a whole file.
export type SignatureNotRead = { file: string; page: number | null; reason: string };

export type SignatureDrop = { reason: string; count: number };

export type SignatureFailedUnit = { pages: string; kind: string };

export type Signature = {
  decisions: SignatureDecision[];
  done: SignatureDone[];
  bodyAnswers: SignatureBodyAnswer[];
  notRead: SignatureNotRead[];
  visionPages: number[];
  drops: SignatureDrop[];
  failedUnits: SignatureFailedUnit[];
};

// The kind of each label of the copy (KIND_LABEL in src/ui/ingest/DecisionRow.tsx). The test keeps the two equal.
export const KIND_LABELS: Readonly<Record<string, string>> = {
  Required: "required",
  Invalid: "invalid",
  Misfit: "misfit",
  Gate: "gate",
  Conflict: "conflict",
  Derived: "derive",
  "Of which": "of-which",
  Answers: "answers",
};

// The states of an open decision, with the period of the copy (STATUS_TEXT and DECISION_TEXT.modelChose).
export const STATES: readonly string[] = [
  "Needs you.",
  "Clef chose. Not accepted yet.",
  "Worked out by code. Not accepted yet.",
  "Convention. Not accepted yet.",
  "Answered by you.",
  "Accepted.",
  "Changed by you.",
  "The model read the tick box. Code cannot prove it. Not accepted yet.",
];

// The source of each mark of the Done group (DONE_SOURCE in src/ui/ingest/review-text.ts).
export const DONE_SOURCES: Readonly<Record<string, DoneSource>> = { you: "person", Clef: "clef", convention: "convention", "worked out by code": "code" };

// The source of each mark after the value of an open decision (decisionValue in review-text.ts). The Clef mark holds
// the score, which the signature leaves out.
const VALUE_SOURCES: readonly (readonly [RegExp, ValueSource])[] = [
  [/^(.*) \(Clef, \d+%\)$/su, "clef"],
  [/^(.*) \(worked out by code\)$/su, "code"],
  [/^(.*) \(the model's reading, not proven by code\)$/su, "model"],
  [/^(.*) \(convention, not accepted\)$/su, "convention"],
  [/^(.*) \(convention\)$/su, "convention"],
];

const SECTIONS = [
  "Sources",
  "Decisions",
  "Done",
  "Facts with an issue",
  "No question in this scheme takes these facts",
  "Facts that a failed unit may take",
  "Mapped facts",
  "Not relevant and replaced",
  "Dropped facts",
] as const;

type Section = (typeof SECTIONS)[number] | "head";

const DROP_REASONS = { quote: "quote check", merged: "copy merged" } as const;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const KIND_PATTERN = Object.keys(KIND_LABELS).map(escape).join("|");
const STATE_PATTERN = STATES.map(escape).join("|");
const DONE_PATTERN = Object.keys(DONE_SOURCES).map(escape).join("|");

const LINE = {
  title: /^Assist facts review$/u,
  summary: /^Summary: \d+ facts?\. .*$/u,
  none: /^None\.$/u,
  decision: new RegExp(`^D\\d+ (${KIND_PATTERN}): (.+?)\\. State: (${STATE_PATTERN})(?: Value: (.*)\\.)?$`, "u"),
  done: new RegExp(`^D\\d+ (?:.*? \\(([^()\\s]+)\\)|([^\\s:()]+)): (.*) \\((${DONE_PATTERN})\\)\\.$`, "u"),
  fact: /^ {2}Fact: "(.*)"(?: \(.*\))?$/u,
  answer: /^ {2}Answer: (.+?)\. Value from the model: (.*?)\.(?: Conversion: .*?)? State: (Accepted\.(?: Your value: .*?\.)?|Not this\.|Not in play\.|Open\.)(?: Issue: .*)?$/u,
  choices: /^ {2}Values of the facts: (.*)$/u,
  // Lines of a decision that the signature leaves out: the reason that puts the question in play, the message of the
  // platform, and the notes.
  decisionNote: /^ {2}(?:(?:Also s|S)hown because .*\.|Message from the platform: .*|Note: .*)$/u,
  file: /^- (?:File \d+: )?(.+?)\.(?: Attachment of file \d+\.)?(?: \d+ characters\.| Not read: (.+))$/u,
  unreadPage: /^ {2}Page (\d+) not read: (.+)$/u,
  visionPages: /^ {2}Pages read by the vision model: (\d+(?:, \d+)*)\.$/u,
  extract: /^- Extract: \d+ facts from the model\. \d+ kept\. (\d+) dropped at the quote check\. (\d+) (?:copy|copies) merged\.$/u,
  unit: /^- Unit \d+ failed \((.+?)\)\. Pages: (.*)\.$/u,
  page: /^Page: .*$/u,
  mapped: /^- .*?: "(.*)"(?: \(line \d+(?: of .*?)?\))?\. Question: (.*?)\. Value: (.*?)\.(?: Conversion: .*?)?(?: Changed by you\.)?(?: Same answer from: .*?\.)?(?: Note: .*)?$/u,
  decided: /^- .*: .*, from D\d+\.$/u,
  issue: /^- .*?: ".*"(?: \(.*?\))?\. Issue: .*$/u,
  unused: /^- .*?: ".*"(?: \(.*?\))?\.(?: Value: .*?\.)? State: (?:Replaced|Not relevant|Not in play)\. Reason: .*$/u,
  dropped: /^- .*?: ".*"\. Value: .*?\. Reason: .*$/u,
} as const;

// The name in "text (Name)", else the whole text.
function nameOf(text: string): string {
  return /^(?:.* )?\(([^()]+)\)$/su.exec(text)?.[1] ?? text;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byKeys<T>(...keys: ((item: T) => string)[]): (a: T, b: T) => number {
  return (a, b) => {
    for (const key of keys) {
      const order = compare(key(a), key(b));
      if (order !== 0) return order;
    }
    return 0;
  };
}

function valueOf(value: string): { value: string; source: ValueSource } | null {
  for (const [pattern, source] of VALUE_SOURCES) {
    const match = pattern.exec(value);
    if (match) return { value: match[1] ?? "", source };
  }
  return null;
}

export class SignatureParseError extends Error {
  constructor(lineNumber: number, line: string) {
    super(`Line ${lineNumber} cannot be read: ${line}`);
    this.name = "SignatureParseError";
  }
}

// The signature of the copy of a facts review.
export function signatureOf(reviewText: string): Signature {
  const lines = reviewText.replace(/\r\n/gu, "\n").replace(/\n$/u, "").split("\n");
  const signature: Signature = { decisions: [], done: [], bodyAnswers: [], notRead: [], visionPages: [], drops: [], failedUnits: [] };
  const drops = new Map<string, number>();
  let section: Section = "head";
  let decision: SignatureDecision | SignatureDone | null = null;
  let file: string | null = null;

  lines.forEach((line, index) => {
    const refuse = (): never => {
      throw new SignatureParseError(index + 1, line);
    };
    const match = (pattern: RegExp): RegExpExecArray | null => pattern.exec(line);

    if (index === 0) return LINE.title.test(line) ? undefined : refuse();
    if (index === 1) return LINE.summary.test(line) ? undefined : refuse();
    if (line === "") {
      // A blank line comes only before the title of a section. The error names the line that is not a known title.
      const next = lines[index + 1];
      if (next === undefined) return refuse();
      if (!(SECTIONS as readonly string[]).includes(next)) throw new SignatureParseError(index + 2, next);
      return;
    }
    if (lines[index - 1] === "") {
      section = line as Section;
      decision = null;
      file = null;
      return;
    }

    let found: RegExpExecArray | null;
    switch (section) {
      case "Sources":
        if ((found = match(LINE.extract))) {
          drops.set(DROP_REASONS.quote, (drops.get(DROP_REASONS.quote) ?? 0) + Number(found[1]));
          drops.set(DROP_REASONS.merged, (drops.get(DROP_REASONS.merged) ?? 0) + Number(found[2]));
          return;
        }
        if ((found = match(LINE.unit))) return void signature.failedUnits.push({ kind: found[1] ?? "", pages: found[2] ?? "" });
        if ((found = match(LINE.file))) {
          file = found[1] ?? "";
          if (found[2] !== undefined) signature.notRead.push({ file, page: null, reason: found[2] });
          return;
        }
        if ((found = match(LINE.unreadPage))) {
          if (file === null) return refuse();
          return void signature.notRead.push({ file, page: Number(found[1]), reason: found[2] ?? "" });
        }
        if ((found = match(LINE.visionPages))) return void signature.visionPages.push(...(found[1] ?? "").split(", ").map(Number));
        return refuse();

      case "Decisions":
        if (match(LINE.none) && lines[index - 1] === "Decisions") return;
        if ((found = match(LINE.decision))) {
          let value: { value: string | null; source: ValueSource } = { value: null, source: "none" };
          if (found[4] !== undefined) value = valueOf(found[4]) ?? refuse();
          const open: SignatureDecision = { kind: KIND_LABELS[found[1] ?? ""] ?? refuse(), name: nameOfDecision(found[2] ?? ""), state: found[3] ?? "", ...value, facts: [], choices: null, answers: [] };
          signature.decisions.push(open);
          decision = open;
          return;
        }
        return decisionLine(decision, line) ? undefined : refuse();

      case "Done":
        if ((found = match(LINE.done))) {
          const closed: SignatureDone = { name: found[1] ?? found[2] ?? "", value: found[3] ?? "", source: DONE_SOURCES[found[4] ?? ""] ?? refuse(), answers: [] };
          signature.done.push(closed);
          decision = closed;
          return;
        }
        return decision !== null && answerLine(decision, line) ? undefined : refuse();

      case "Mapped facts":
        if (match(LINE.page)) return;
        if ((found = match(LINE.mapped))) return void signature.bodyAnswers.push({ question: nameOf(found[2] ?? ""), value: found[3] ?? "", quote: found[1] ?? "" });
        // A fact whose value came from a closed decision. The Done group holds its value.
        if (match(LINE.decided)) return;
        return refuse();

      case "Facts with an issue":
      case "No question in this scheme takes these facts":
      case "Facts that a failed unit may take":
        return match(LINE.issue) ? undefined : refuse();

      case "Not relevant and replaced":
        return match(LINE.unused) ? undefined : refuse();

      // Each dropped fact has its line here. The Extract line of the Sources gives the count.
      case "Dropped facts":
        return match(LINE.dropped) ? undefined : refuse();

      default:
        return refuse();
    }
  });

  // reviewText always writes the Decisions section. A text without it is not a whole copy of a review.
  if (!lines.includes("Decisions")) throw new Error("The text has no Decisions section.");
  signature.drops = [...drops].map(([reason, count]) => ({ reason, count }));
  return sortSignature(signature);
}

// The name of an open decision: "Name (text)" or "Name".
function nameOfDecision(text: string): string {
  return /^(\S+) \(.*\)$/su.exec(text)?.[1] ?? text;
}

function answerLine(decision: { answers: SignatureAnswer[] }, line: string): boolean {
  const found = LINE.answer.exec(line);
  if (!found) return false;
  decision.answers.push({ name: nameOf(found[1] ?? ""), value: found[2] ?? "", state: found[3] ?? "" });
  return true;
}

function decisionLine(decision: SignatureDecision | SignatureDone | null, line: string): boolean {
  if (decision === null || !("facts" in decision)) return false;
  let found: RegExpExecArray | null;
  if ((found = LINE.fact.exec(line))) {
    decision.facts.push(found[1] ?? "");
    return true;
  }
  if ((found = LINE.choices.exec(line))) {
    decision.choices = found[1] ?? "";
    return true;
  }
  return answerLine(decision, line) || LINE.decisionNote.test(line);
}

const byAnswer = byKeys<SignatureAnswer>((answer) => answer.name, (answer) => answer.value, (answer) => answer.state);

function sortSignature(signature: Signature): Signature {
  const decisions = signature.decisions.map((item) => ({ ...item, facts: [...item.facts].sort(compare), answers: [...item.answers].sort(byAnswer) }));
  return {
    decisions: decisions.sort(byKeys((item) => item.name, (item) => item.facts.join("\n"), (item) => item.kind, (item) => item.value ?? "", (item) => item.state)),
    done: signature.done.map((item) => ({ ...item, answers: [...item.answers].sort(byAnswer) })).sort(byKeys((item) => item.name, (item) => item.value, (item) => item.source)),
    bodyAnswers: [...signature.bodyAnswers].sort(byKeys((item) => item.question, (item) => item.quote, (item) => item.value)),
    notRead: [...signature.notRead].sort(byKeys((item) => item.file, (item) => String(item.page ?? -1).padStart(6, "0"), (item) => item.reason)),
    visionPages: [...signature.visionPages].sort((a, b) => a - b),
    drops: [...signature.drops].sort(byKeys((item) => item.reason)),
    failedUnits: [...signature.failedUnits].sort(byKeys((item) => item.pages, (item) => item.kind)),
  };
}

// One item of a signature for the diff: its label, the rank of its list, and its fields as text. A field of null shows
// as "none".
type Fields = Record<string, string | null>;
type Entry = { label: string; rank: number; fields: Fields };

function answersText(answers: readonly SignatureAnswer[]): string {
  return answers.map((answer) => `${answer.name} = ${answer.value} (${answer.state})`).join("; ");
}

// A label for each item. A second item with the same label gets a number, in the order of the sort.
function labelled(items: readonly Entry[]): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  for (const item of items) {
    let label = item.label;
    for (let count = 2; entries.has(label); count += 1) label = `${item.label} #${count}`;
    entries.set(label, { ...item, label });
  }
  return entries;
}

function entriesOf(signature: Signature): Map<string, Entry> {
  const optional = (name: string, value: string | null | undefined): Record<string, string> => (value === null || value === undefined || value === "" ? {} : { [name]: value });
  return labelled([
    ...signature.decisions.map((item) => ({
      label: `Decision ${item.name}`,
      rank: 0,
      fields: {
        kind: item.kind,
        state: item.state,
        value: item.value,
        source: item.source,
        ...optional("facts", item.facts.join(" | ")),
        ...optional("choices", item.choices),
        ...optional("answers", answersText(item.answers)),
      },
    })),
    ...signature.done.map((item) => ({ label: `Done ${item.name}`, rank: 1, fields: { value: item.value, source: item.source, ...optional("answers", answersText(item.answers)) } })),
    ...signature.bodyAnswers.map((item) => ({ label: `Body answer ${item.question}`, rank: 2, fields: { value: item.value, quote: item.quote } })),
    ...signature.notRead.map((item) => ({ label: item.page === null ? `File not read ${item.file}` : `Page not read ${item.file} page ${item.page}`, rank: 3, fields: { reason: item.reason } })),
    ...signature.visionPages.map((page) => ({ label: `Vision page ${page}`, rank: 4, fields: {} })),
    ...signature.drops.map((item) => ({ label: `Drops ${item.reason}`, rank: 5, fields: { count: String(item.count) } })),
    ...signature.failedUnits.map((item) => ({ label: `Failed unit, pages ${item.pages}`, rank: 6, fields: { kind: item.kind } })),
  ]);
}

function shown(value: string | null | undefined): string {
  return value === null || value === undefined ? "none" : JSON.stringify(value);
}

function only(label: string, fields: Fields, which: "first" | "second"): string {
  const parts = Object.entries(fields).map(([name, value]) => `${name} ${shown(value)}`);
  return `${label}: only in the ${which} signature${parts.length === 0 ? "" : ` (${parts.join(", ")})`}`;
}

// The differences between two signatures, one line each, in the order of the signature. Each line names the item by
// its question name, page, or drop reason, and shows the old and the new value. An empty list means equal signatures.
export function diffSignatures(a: Signature, b: Signature): string[] {
  const first = entriesOf(a);
  const second = entriesOf(b);
  // The labels of both signatures, by the rank of their list. The sort is stable, so each list keeps its order.
  const labels = [...first.values(), ...[...second.values()].filter((entry) => !first.has(entry.label))].sort((x, y) => x.rank - y.rank).map((entry) => entry.label);
  const lines: string[] = [];
  for (const label of labels) {
    const old = first.get(label)?.fields;
    const now = second.get(label)?.fields;
    if (old === undefined) {
      if (now !== undefined) lines.push(only(label, now, "second"));
      continue;
    }
    if (now === undefined) {
      lines.push(only(label, old, "first"));
      continue;
    }
    for (const name of new Set([...Object.keys(old), ...Object.keys(now)])) {
      if (old[name] !== now[name]) lines.push(`${label}: ${name} ${shown(old[name])} -> ${shown(now[name])}`);
    }
  }
  return lines;
}
