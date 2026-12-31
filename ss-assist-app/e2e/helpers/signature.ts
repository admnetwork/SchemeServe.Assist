import {
  REVIEW_DATA_MARKER,
  REVIEW_DATA_VERSION,
  type ReviewData,
  type ReviewDataDecision,
  type ReviewDataIssueSection,
  type ReviewDataPick,
  type ReviewDataValueSource,
} from "../../src/jobs/submission/review-data";

// The decision signature of the e2e tests (slice 5 Tasks 27 and 35, spec "The decision signature"). Code reads it from
// the data block of the copy of the facts review (reviewData in src/jobs/submission/review-text.ts), never from the text for
// people (spec decision 10). The block and this file share the types of src/jobs/submission/review-data.ts.
// The signature holds each item that code or the platform writes (spec decisions 8 and 9). It leaves out the decision
// numbers, the durations, the Clef score, the summary counts (they repeat the items), and each "model" field of the
// block: the label of a fact, a conversion, a question or a reason of the model. Values stay. Each list has a stable sort.
// The count of the texts whose encoding code repaired is information only (spec decision 11). It is in info, and
// diffSignatures leaves it out.
// A copy that has no block, or a block that does not parse, has another version, has no body, or has a bad item, is
// refused. The e2e copy runs after the quote input exists, so a block with no body is a fault (review O5 of Task 35).
// The error holds fixed text only, never the block, because the block holds case data (spec decision 8).

// One answer of an "answers" decision: the question name, the model's value, the person's value, and the state.
export type SignatureAnswer = { name: string; value: string; given: string | null; state: string };

// An open decision. The name of a decision is its question name. An "answers" decision has the label of its fact as
// its name, which is model text, so its name is the list of the question names of its answers. choices is the list of
// the values of the facts of a conflict, else null. facts holds the quotes of the decision. message is the message from
// the platform, else null.
export type SignatureDecision = {
  kind: string;
  name: string;
  state: string;
  value: string | null;
  source: ReviewDataValueSource | "none";
  facts: string[];
  choices: string | null;
  message: string | null;
  answers: SignatureAnswer[];
  // The quotes of the facts with an issue on the question (Task 9ai). Present only when the decision has such a fact.
  issueFacts?: string[];
};

// A closed decision: its kind, its value, who gave it, and the answers of an "answers" decision.
export type SignatureDone = { kind: string; name: string; value: string; source: string; answers: SignatureAnswer[] };

// A fact whose value came from a closed decision: the name of that decision, and the value.
export type SignatureDecided = { decision: string; value: string };

// An answer of the quote body: the question name or cell, the value, and its source.
export type SignatureBodyAnswer = { name: string; value: string; source: string };

// A mapped fact: the question name (else the question text), the value that goes to the question, and the quote.
export type SignatureMapped = { question: string; value: string; quote: string };

// A fact with an issue: its section, its quote, the fixed issue text of check-mapping.ts, and the person's mark.
// failedValue is the model's value that failed a form check or the join check (Task 9ai). Present only when known.
export type SignatureIssue = { section: ReviewDataIssueSection; quote: string; issue: string; marked: boolean; failedValue?: string };

// A fact that is not relevant, replaced, or not in play: its quote, its value, and its state.
export type SignatureUnused = { quote: string; value: string | null; state: string };

// A file or a page that Assist did not read, with the code of the reason. page is null for a whole file.
export type SignatureNotRead = { file: string; page: number | null; reason: string };

// A page that the vision model read: the page, the file of a bundle, and whether code checked its tick boxes.
export type SignatureVisionPage = { page: number; file: string | null; checked: boolean };

export type SignatureDrop = { reason: string; count: number };

export type SignatureFailedUnit = { pages: string; kind: string };

// Information that the signature shows, but that diffSignatures leaves out (spec decision 11).
export type SignatureInfo = { repairedTexts: number };

export type Signature = {
  decisions: SignatureDecision[];
  done: SignatureDone[];
  decided: SignatureDecided[];
  body: SignatureBodyAnswer[];
  mapped: SignatureMapped[];
  issues: SignatureIssue[];
  unused: SignatureUnused[];
  notRead: SignatureNotRead[];
  visionPages: SignatureVisionPage[];
  drops: SignatureDrop[];
  // The count of the copies of a fact that code merged. A merged copy is no drop (mapping-run.ts).
  merged: number;
  failedUnits: SignatureFailedUnit[];
  info: SignatureInfo;
};

// The error of a copy that the reader cannot read. The message is fixed text only.
export class SignatureReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureReadError";
  }
}

const NO_BLOCK = "The copy has no review data block.";
const NOT_JSON = "The review data block is not valid JSON.";
const UNKNOWN_VERSION = "The review data block has an unknown version.";
const BAD_SHAPE = "The review data block does not have the expected shape.";
const NO_BODY = "The review data block has no body.";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The lists of the block that the signature reads. signatureOf turns a fault in an item into the same fixed error, so a
// reader never gets a message that holds data.
const LISTS = ["decisions", "decided", "mapped", "issues", "unused"] as const;
const SOURCE_LISTS = ["files", "notReadPages", "visionPages", "drops", "failedUnits"] as const;

// The data block after the last marker line of the copy.
function readBlock(copy: string): ReviewData {
  const text = copy.replace(/\r\n/gu, "\n");
  const marker = `\n${REVIEW_DATA_MARKER}\n`;
  const at = text.lastIndexOf(marker);
  if (at < 0) throw new SignatureReadError(NO_BLOCK);
  let value: unknown;
  try {
    value = JSON.parse(text.slice(at + marker.length));
  } catch {
    throw new SignatureReadError(NOT_JSON);
  }
  if (!isObject(value)) throw new SignatureReadError(BAD_SHAPE);
  if (value.version !== REVIEW_DATA_VERSION) throw new SignatureReadError(UNKNOWN_VERSION);
  const { sources, body } = value;
  if (LISTS.some((name) => !Array.isArray(value[name])) || !isObject(sources) || SOURCE_LISTS.some((name) => !Array.isArray(sources[name]))) {
    throw new SignatureReadError(BAD_SHAPE);
  }
  if (body === null) throw new SignatureReadError(NO_BODY);
  if (!Array.isArray(body)) throw new SignatureReadError(BAD_SHAPE);
  if (typeof sources.repairedTexts !== "number") throw new SignatureReadError(BAD_SHAPE);
  return value as ReviewData;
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

// A number as text that sorts in the order of the numbers.
function padded(value: number | null): string {
  return value === null ? "" : String(value).padStart(9, "0");
}

const byAnswer = byKeys<SignatureAnswer>((answer) => answer.name, (answer) => answer.value, (answer) => answer.given ?? "", (answer) => answer.state);

function answersOf(picks: readonly ReviewDataPick[]): SignatureAnswer[] {
  return picks.map((pick) => ({ name: pick.name, value: pick.value, given: pick.given, state: pick.state })).sort(byAnswer);
}

// The key of a decision: its question name. An "answers" decision has the question names of its answers, else its
// quotes. Its label is model text.
function nameOf(decision: ReviewDataDecision): string {
  if (decision.name !== null) return decision.name;
  const names = [...new Set(decision.answers.map((answer) => answer.name))].sort(compare);
  if (names.length > 0) return names.join(", ");
  if (decision.facts.length > 0) return [...decision.facts].sort(compare).join(" | ");
  return decision.kind;
}

// The value of a closed decision: the value of its one answer, else each answer with its name.
function closedValueOf(answers: readonly { name: string; value: string }[]): string {
  if (answers.length === 1) return answers[0]!.value;
  if (answers.length === 0) return "no answer accepted";
  return answers.map((answer) => `${answer.name} = ${answer.value}`).join(", ");
}

// The signature of the copy of a facts review. A fault in an item of the block, such as a list that is null, gives the
// fixed error of a bad shape (review O6 of Task 35).
export function signatureOf(copy: string): Signature {
  const data = readBlock(copy);
  try {
    return signatureOfData(data);
  } catch {
    throw new SignatureReadError(BAD_SHAPE);
  }
}

function signatureOfData(data: ReviewData): Signature {
  const names = new Map(data.decisions.map((decision) => [decision.number, nameOf(decision)]));
  const open = data.decisions.filter((decision) => decision.closed === null);
  const closed = data.decisions.flatMap((decision) => (decision.closed === null ? [] : [{ decision, closed: decision.closed }]));
  const { sources } = data;
  return {
    decisions: open
      .map((decision) => ({
        kind: decision.kind,
        name: nameOf(decision),
        state: decision.state,
        value: decision.value?.value ?? null,
        source: decision.value?.source ?? ("none" as const),
        facts: [...decision.facts].sort(compare),
        choices: decision.choices === null ? null : decision.choices.join(", "),
        message: decision.message,
        answers: answersOf(decision.answers),
        ...((decision.issueFacts ?? []).length === 0 ? {} : { issueFacts: [...(decision.issueFacts ?? [])].sort(compare) }),
      }))
      .sort(byKeys((item) => item.name, (item) => item.facts.join("\n"), (item) => item.kind, (item) => item.value ?? "", (item) => item.state)),
    done: closed
      .map(({ decision, closed: by }) => ({ kind: decision.kind, name: nameOf(decision), value: closedValueOf(by.answers), source: by.source, answers: answersOf(decision.answers) }))
      .sort(byKeys((item) => item.name, (item) => item.value, (item) => item.kind, (item) => item.source)),
    decided: data.decided.map((fact) => ({ decision: names.get(fact.decision) ?? "unknown decision", value: fact.value })).sort(byKeys((item) => item.decision, (item) => item.value)),
    body: data.body!.map((answer) => ({ name: answer.name, value: answer.value, source: answer.source })).sort(byKeys((item) => item.name, (item) => item.value, (item) => item.source)),
    mapped: data.mapped.map((fact) => ({ question: fact.question ?? fact.questionText ?? "", value: fact.value, quote: fact.quote })).sort(byKeys((item) => item.question, (item) => item.quote, (item) => item.value)),
    issues: data.issues.map((item) => ({ section: item.section, quote: item.quote, issue: item.issue, marked: item.marked, ...(item.failedValue === null || item.failedValue === undefined ? {} : { failedValue: item.failedValue }) })).sort(byKeys((item) => item.section, (item) => item.quote, (item) => item.issue)),
    unused: data.unused.map((item) => ({ quote: item.quote, value: item.value, state: item.state })).sort(byKeys((item) => item.quote, (item) => item.value ?? "", (item) => item.state)),
    notRead: [
      ...sources.files.flatMap((file) => (file.notRead === null ? [] : [{ file: file.name, page: null, reason: file.notRead }])),
      ...sources.notReadPages.map((page) => ({ file: page.file, page: page.page, reason: page.reason })),
    ].sort(byKeys((item) => item.file, (item) => padded(item.page), (item) => item.reason)),
    visionPages: sources.visionPages.map((page) => ({ page: page.page, file: page.file, checked: page.checked })).sort(byKeys((item) => padded(item.page), (item) => item.file ?? "")),
    drops: sources.drops.map((drop) => ({ reason: drop.reason, count: drop.count })).sort(byKeys((item) => item.reason)),
    merged: sources.extract?.merged ?? 0,
    failedUnits: sources.failedUnits.map((unit) => ({ pages: unit.pages.join(", "), kind: unit.kind })).sort(byKeys((item) => item.pages, (item) => item.kind)),
    info: { repairedTexts: sources.repairedTexts },
  };
}

// One item of a signature for the diff: its label, the rank of its list, and its fields as text. A field of null shows
// as "none".
type Fields = Record<string, string | null>;
type Entry = { label: string; rank: number; fields: Fields };

function answersText(answers: readonly SignatureAnswer[]): string {
  return answers.map((answer) => `${answer.name} = ${answer.value}${answer.given === null ? "" : ` (your value ${answer.given})`} (${answer.state})`).join("; ");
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
        ...optional("message", item.message),
        ...optional("answers", answersText(item.answers)),
        ...optional("issueFacts", item.issueFacts?.join(" | ")),
      },
    })),
    ...signature.done.map((item) => ({ label: `Done ${item.name}`, rank: 1, fields: { kind: item.kind, value: item.value, source: item.source, ...optional("answers", answersText(item.answers)) } })),
    ...signature.decided.map((item) => ({ label: `Decided fact of ${item.decision}`, rank: 2, fields: { value: item.value } })),
    ...signature.body.map((item) => ({ label: `Body answer ${item.name}`, rank: 3, fields: { value: item.value, source: item.source } })),
    ...signature.mapped.map((item) => ({ label: `Mapped fact ${item.question}`, rank: 4, fields: { value: item.value, quote: item.quote } })),
    ...signature.issues.map((item) => ({ label: `Fact with an issue ${JSON.stringify(item.quote)} (${item.section})`, rank: 5, fields: { issue: item.issue, marked: item.marked ? "yes" : "no", ...optional("failedValue", item.failedValue) } })),
    // The value is in the label, so that two facts of one quote keep their labels when a value changes.
    ...signature.unused.map((item) => ({ label: `Unused fact ${JSON.stringify(item.quote)} value ${shown(item.value)}`, rank: 6, fields: { state: item.state } })),
    ...signature.notRead.map((item) => ({ label: item.page === null ? `File not read ${item.file}` : `Page not read ${item.file} page ${item.page}`, rank: 7, fields: { reason: item.reason } })),
    ...signature.visionPages.map((item) => ({ label: `Vision page ${item.page}`, rank: 8, fields: { file: item.file, checked: item.checked ? "yes" : "no" } })),
    ...signature.drops.map((item) => ({ label: `Drops ${item.reason}`, rank: 9, fields: { count: String(item.count) } })),
    { label: "Merged copies", rank: 10, fields: { count: String(signature.merged) } },
    ...signature.failedUnits.map((item) => ({ label: `Failed unit, pages ${item.pages}`, rank: 11, fields: { kind: item.kind } })),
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
// The info of a signature is not compared (spec decision 11).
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
