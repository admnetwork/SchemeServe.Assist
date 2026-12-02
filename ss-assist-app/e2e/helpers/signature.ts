// The decision signature of the e2e tests (slice 5 Task 27, spec "The decision signature"). Code reads it from the copy
// of the facts review (reviewText in src/ui/ingest/review-text.ts), so the signature follows what the person sees.
// The signature holds each item that code or the platform writes. It leaves out the decision numbers, the durations,
// the Clef score, the summary counts (they repeat the items), and the free text of the model, such as a conversion, a
// question, a reason, or the label of a fact. Values stay. Each list has a stable sort (Nic, 2026-12-02).
// The parser knows each kind of line of the copy. It refuses a line that it cannot read. It never skips a line in
// silence. The error gives the line number, the section, and the expected kind of line, never the line itself, because
// the line can hold case data (spec decision 8).
//
// The copy does not yet hold four items of the spec. Task 35 adds them to the copy:
// 1. The kind of a closed decision. The Done line has no kind (review-text.ts, doneLine).
// 2. The full body. The signature takes the mapped facts as the body answers. The answers from defaults or the case,
//    and the question of a decided fact, are not in the copy.
// 3. The checked state and the file of each page that the vision model read. The copy gives the page numbers only.
// 4. The counts of the dropped quotes and of the other drop reasons. The copy gives only the facts dropped at the quote
//    check and the merged copies.

// The source of the value of an open decision, as the copy marks it.
export type ValueSource = "code" | "clef" | "convention" | "model" | "none";

// Who gave the value of a closed decision, as the Done group marks it.
export type DoneSource = "person" | "clef" | "convention" | "code";

export type SignatureAnswer = { name: string; value: string; state: string };

// The name of a decision is its question name. An "answers" decision has the label of its fact as its name, which is
// model text, so its name is the list of the question names of its answers. choices is the line "Values of the facts" of
// a conflict, else null. facts holds the quotes of the decision. message is the message from the platform, else null.
// The notes of a decision are code text that repeats the kind, the value, and the state, so the signature leaves them out.
export type SignatureDecision = { kind: string; name: string; state: string; value: string | null; source: ValueSource; facts: string[]; choices: string | null; message: string | null; answers: SignatureAnswer[] };

export type SignatureDone = { name: string; value: string; source: DoneSource; answers: SignatureAnswer[] };

// A mapped fact of the review: the question as the copy gives it, the value that goes to the question, and the quote.
// The question is "text (form name)", the form name, or the text only when the question has no form name. The copy
// cannot tell the last case from the first, so the signature keeps the whole question.
export type SignatureBodyAnswer = { question: string; value: string; quote: string };

// A fact whose value came from a closed decision: the name of that decision in the Done section, and the value.
export type SignatureDecided = { decision: string; value: string };

// The section of a fact with an issue.
export type IssueSection = "issue" | "no question" | "failed unit";

// A fact with an issue: its section, its quote, the fixed issue text of check-mapping.ts, and the person's mark. The
// model's question and reason are model text, so the signature leaves them out.
export type SignatureIssue = { section: IssueSection; quote: string; issue: string; marked: boolean };

// A fact that is not relevant, replaced, or not in play: its quote, its value, and its state. The reason is model text.
export type SignatureUnused = { quote: string; value: string | null; state: string };

// A file or a page that Assist did not read. page is null for a whole file.
export type SignatureNotRead = { file: string; page: number | null; reason: string };

export type SignatureDrop = { reason: string; count: number };

export type SignatureFailedUnit = { pages: string; kind: string };

export type Signature = {
  decisions: SignatureDecision[];
  done: SignatureDone[];
  bodyAnswers: SignatureBodyAnswer[];
  decided: SignatureDecided[];
  issues: SignatureIssue[];
  unused: SignatureUnused[];
  notRead: SignatureNotRead[];
  visionPages: number[];
  drops: SignatureDrop[];
  failedUnits: SignatureFailedUnit[];
  // The count of the texts of the model replies whose broken encoding code repaired (Task 9ag). 0 when the copy has no
  // such line.
  repairedTexts: number;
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
  Conversion: "conversion",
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
  "Not proven by code. Not accepted yet.",
];

// The source of each mark of the Done group (DONE_SOURCE in src/ui/ingest/review-text.ts).
export const DONE_SOURCES: Readonly<Record<string, DoneSource>> = { you: "person", Clef: "clef", convention: "convention", "worked out by code": "code" };

// The source of each mark after the value of an open decision (decisionValue in review-text.ts). The Clef mark holds
// the score, which the signature leaves out.
const VALUE_SOURCES: readonly (readonly [RegExp, ValueSource])[] = [
  [/^(.*) \(Clef, \d+%\)$/su, "clef"],
  [/^(.*) \(worked out by code\)$/su, "code"],
  [/^(.*) \(the model's reading, not proven by code\)$/su, "model"],
  // The model's value of a Conversion decision (Task 9l). The kind tells it from a tick reading.
  [/^(.*) \(the model's value, not proven by code\)$/su, "model"],
  [/^(.*) \(convention, not accepted\)$/su, "convention"],
  [/^(.*) \(convention\)$/su, "convention"],
];

// The sections of the copy, in the order of reviewText.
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
  "Repaired facts",
] as const;

type Section = (typeof SECTIONS)[number] | "head";

// The kinds of line that each section can hold, for the error of a line that the parser cannot read.
const EXPECTED: Record<Section, string> = {
  head: "a section title",
  Sources: "a file, a page not read, the vision pages, the extract counts, the count of repaired texts, or a failed unit",
  Decisions: "a decision or a line of a decision",
  Done: "a closed decision or one of its answers",
  "Facts with an issue": "a fact with an issue",
  "No question in this scheme takes these facts": "a fact with an issue",
  "Facts that a failed unit may take": "a fact with an issue",
  "Mapped facts": "a page, a mapped fact, or a fact from a closed decision",
  "Not relevant and replaced": "a fact that is not relevant or replaced",
  "Dropped facts": "a dropped fact",
  "Repaired facts": "a repaired fact",
};

// The issue messages that the copy can show: each message of messageOf in src/domain/ingest/check-mapping.ts,
// TICK_READING_NOTE of the same file, and UNPLACED_MESSAGE of src/domain/ingest/review.ts. The test keeps the list equal
// to the source. The parser matches the issue of a line against this list, so that the model's text after the issue
// cannot move into it.
export const ISSUE_MESSAGES: readonly string[] = [
  "The quote of this fact is not in the submission, so code dropped the fact.",
  "A disposition names a fact that does not exist, so code dropped it.",
  "This fact has no disposition.",
  "This fact has more than one disposition. It must have one, or each must take a part of the fact that its conversion names.",
  "No question takes this fact.",
  "The model asked a question about this fact.",
  "Only a later fact that a question takes can replace this fact.",
  "The published set has no such question or part.",
  "Core's check does not ask this question for this quote type.",
  "The value does not have the shape that the question takes.",
  "The value differs from the fact, and no conversion says why.",
  "Code cannot prove the conversion of the model. Accept the value, or enter another.",
  "The value differs from the part of the fact that its conversion names.",
  "The value joins two names with t/a or trading as. Code cannot prove the join from the facts.",
  'The value is the whole amount, but the submission states an "of which" part of it right after. Take the part out, or answer the question yourself.',
  'The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part.',
  "Code cannot prove which column the marked box stands for.",
  "The value fits no option of the question.",
  "The question takes a number that code works out from the value.",
  "The options of the question come from a data lookup that was not read.",
  "The question needs a date as yyyy-MM-dd.",
  "The question needs a plain number.",
  "The question needs a valid postcode.",
  "Code cannot read the scheme's postcode form, so it cannot check the postcode.",
  "The fact differs from the person's answer. The person's answer wins.",
  "Two facts give the question different values.",
  "The question is not in play for these answers, so Core's check does not ask it.",
  "Code cannot tell whether the question is in play. Code treats it as in play.",
  "The question is in play only after an answer that the submission does not give.",
  "The question is required, is in play, and has no answer.",
  "The question is required, may be in play, and has no answer.",
  "No question took this fact, but a unit failed. A question of its pages may take it.",
];

// The mark of the person after the issue of a fact (openLine in review-text.ts).
const MARKED = " Marked as not needed.";

const ISSUE_SECTIONS: Record<string, IssueSection> = {
  "Facts with an issue": "issue",
  "No question in this scheme takes these facts": "no question",
  "Facts that a failed unit may take": "failed unit",
};

const DROP_REASONS = { quote: "quote check", merged: "copy merged" } as const;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const KIND_PATTERN = Object.keys(KIND_LABELS).map(escape).join("|");
const STATE_PATTERN = STATES.map(escape).join("|");
const DONE_PATTERN = Object.keys(DONE_SOURCES).map(escape).join("|");
// The longest message first, so that a message that starts another message cannot take its place.
const ISSUE_PATTERN = [...ISSUE_MESSAGES]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join("|");

// The patterns of the lines of the copy. The test checks that each field marker of review-text.ts, such as "Conversion: ",
// is in one of these patterns. A new field of the copy then fails the test until the parser knows it.
export const LINE = {
  title: /^Assist facts review$/u,
  summary: /^Summary: \d+ facts?\. \d+ mapped\. \d+ need you\. \d+ not relevant\.(?: \d+ with an issue\.)?(?: \d+ with no question\.)?(?: \d+ that a failed unit may take\.)?$/u,
  none: /^None\.$/u,
  decision: new RegExp(`^D\\d+ (${KIND_PATTERN}): (.+?)\\. State: (${STATE_PATTERN})(?: Value: (.*)\\.)?$`, "u"),
  // The name is "text (Name)", or the name alone. A closed "answers" decision has the label of its fact, which is model
  // text and can hold any character. The parser then takes the name and the value from the answer lines.
  done: new RegExp(`^D(\\d+) (?:.*? \\(([^()\\s]+)\\)|(.+?)): (.*) \\((${DONE_PATTERN})\\)\\.$`, "u"),
  fact: /^ {2}Fact: "(.*)"(?: \(.*\))?$/u,
  answer: /^ {2}Answer: (.+?)\. Value from the model: (.*?)\.(?: Conversion: .*?)? State: (Accepted\.(?: Your value: .*?\.)?|Not this\.|Not in play\.|Open\.)(?: Issue: .*)?$/u,
  choices: /^ {2}Values of the facts: (.*)$/u,
  // Lines of a decision that the signature leaves out: the reason that puts the question in play, the message of the
  // notes. The message of the platform has its own pattern.
  decisionNote: /^ {2}(?:(?:Also s|S)hown because .*\.|Note: .*)$/u,
  message: /^ {2}Message from the platform: (.*)$/u,
  file: /^- (?:File \d+: )?(.+?)\.(?: Attachment of file \d+\.)?(?: \d+ characters\.| Not read: (.+))$/u,
  unreadPage: /^ {2}Page (\d+) not read: (.+)$/u,
  visionPages: /^ {2}Pages read by the vision model: (\d+(?:, \d+)*)\.$/u,
  extract: /^- Extract: \d+ facts from the model\. \d+ kept\. (\d+) dropped at the quote check\. (\d+) (?:copy|copies) merged\.$/u,
  unit: /^- Unit \d+ failed \((.+?)\)\. Pages: (.*)\.$/u,
  page: /^Page: .*$/u,
  mapped: /^- .*?: "(.*)"(?: \(line \d+(?: of .*?)?\))?\. Question: (.*?)\. Value: (.*?)\.(?: Conversion: .*?)?(?: Changed by you\.)?(?: Same answer from: .*?\.)?(?: Note: .*)?$/u,
  // A fact whose value came from a closed decision: "- <label>: <value>, from D<n>." It never holds a question. The label
  // is model text and can hold ": ", so the parser splits the label from the value after the parse, with the value of
  // D<n> in the Done section.
  decided: /^- (?!.*\. Question: )(.+), from D(\d+)\.$/u,
  // The quote is lazy and the issue is from the closed list, so that the model's text after the issue cannot move into
  // the quote or the issue. The parser reads the rest of the line after the parse of the line.
  issue: new RegExp(`^- .*?: "(.*?)"(?: \\(line .*?\\))?\\. Issue: (${ISSUE_PATTERN})(.*)$`, "u"),
  // The start of the model's text after the issue of a fact (openLine in review-text.ts).
  modelTail: /^ (?:The model asks: |The model's reason: )/u,
  // The quote and the value are lazy, so the first state marker after them is the state. The reason is model text.
  unused: /^- .*?: "(.*?)"(?: \(line .*?\))?\.(?: Value: (.*?)\.)? State: (Replaced|Not relevant|Not in play)\. Reason: .*$/u,
  dropped: /^- .*?: ".*"\. Value: .*?\. Reason: .*$/u,
  // The count of the repaired texts of the model replies (repairedText in src/ui/ingest/mapping-run.ts).
  repairedCount: /^- Assist repaired the encoding of (\d+) texts? in the model replies\.$/u,
  // A repaired fact: the label, and the quote before and after the repair. All three are model text, and the count line
  // of the Sources gives the count, so the signature leaves the line out.
  repaired: /^- .*?: ".*" repaired to ".*"\.$/u,
} as const;

// The name in "text (Name)", else the whole text. Use it only where the copy always gives the name.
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

// The error of a line that the parser cannot read. The message holds fixed text only: the line number, the section,
// and the expected kind of line.
export class SignatureParseError extends Error {
  constructor(lineNumber: number, section: string, expected: string) {
    super(`Line ${lineNumber} (section ${section}) cannot be read. Expected ${expected}.`);
    this.name = "SignatureParseError";
  }
}

// The name of an open decision: "Name (text)" or "Name".
function nameOfDecision(text: string): string {
  return /^(\S+) \(.*\)$/su.exec(text)?.[1] ?? text;
}

// The key of an "answers" decision: the question names of its answers, else its quotes. The label is model text.
function answersName(item: { name: string; answers: SignatureAnswer[]; facts?: string[] }): string {
  const names = [...new Set(item.answers.map((answer) => answer.name))].sort(compare);
  if (names.length > 0) return names.join(", ");
  if (item.facts !== undefined && item.facts.length > 0) return [...item.facts].sort(compare).join(" | ");
  return item.name;
}

// The signature of the copy of a facts review.
export function signatureOf(reviewText: string): Signature {
  const lines = reviewText.replace(/\r\n/gu, "\n").replace(/\n$/u, "").split("\n");
  const signature: Signature = { decisions: [], done: [], bodyAnswers: [], decided: [], issues: [], unused: [], notRead: [], visionPages: [], drops: [], failedUnits: [], repairedTexts: 0 };
  const drops = new Map<string, number>();
  // The numbers of the closed decisions, and each decided fact with its line, for the check after the parse.
  const doneNumbers = new Map<number, SignatureDone>();
  const decided: { lineNumber: number; number: number; body: string }[] = [];
  // The closed decisions that have answers: the Done line of an "answers" decision is followed by its answers.
  const doneWithAnswers = new Set<SignatureDone>();
  let section: Section = "head";
  let sectionIndex = -1;
  let decision: SignatureDecision | SignatureDone | null = null;
  let file: string | null = null;

  lines.forEach((line, index) => {
    const refuse = (expected: string = EXPECTED[section]): never => {
      throw new SignatureParseError(index + 1, section, expected);
    };
    const match = (pattern: RegExp): RegExpExecArray | null => pattern.exec(line);

    if (index === 0) return LINE.title.test(line) ? undefined : refuse("the title of the copy");
    if (index === 1) return LINE.summary.test(line) ? undefined : refuse("the summary");
    if (line === "") {
      // A blank line comes only before the title of a section, in the order of the copy.
      const next = lines[index + 1];
      if (next === undefined) return refuse();
      const at = (SECTIONS as readonly string[]).indexOf(next);
      if (at < 0) throw new SignatureParseError(index + 2, section, "a section title");
      if (at <= sectionIndex) throw new SignatureParseError(index + 2, section, "a section title in the order of the copy, each section once");
      return;
    }
    if (lines[index - 1] === "") {
      section = line as Section;
      sectionIndex = (SECTIONS as readonly string[]).indexOf(line);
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
        if ((found = match(LINE.repairedCount))) return void (signature.repairedTexts += Number(found[1]));
        if ((found = match(LINE.unit))) return void signature.failedUnits.push({ kind: found[1] ?? "", pages: found[2] ?? "" });
        if ((found = match(LINE.file))) {
          file = found[1] ?? "";
          if (found[2] !== undefined) signature.notRead.push({ file, page: null, reason: found[2] });
          return;
        }
        if ((found = match(LINE.unreadPage))) {
          if (file === null) return refuse("a page not read after the line of its file");
          return void signature.notRead.push({ file, page: Number(found[1]), reason: found[2] ?? "" });
        }
        if ((found = match(LINE.visionPages))) return void signature.visionPages.push(...(found[1] ?? "").split(", ").map(Number));
        return refuse();

      case "Decisions":
        if (match(LINE.none) && lines[index - 1] === "Decisions") return;
        if ((found = match(LINE.decision))) {
          let value: { value: string | null; source: ValueSource } = { value: null, source: "none" };
          if (found[4] !== undefined) value = valueOf(found[4]) ?? refuse("a decision value with a known source");
          const open: SignatureDecision = { kind: KIND_LABELS[found[1] ?? ""] ?? refuse(), name: nameOfDecision(found[2] ?? ""), state: found[3] ?? "", ...value, facts: [], choices: null, message: null, answers: [] };
          signature.decisions.push(open);
          decision = open;
          return;
        }
        return decisionLine(decision, line) ? undefined : refuse();

      case "Done":
        if ((found = match(LINE.done))) {
          const closed: SignatureDone = { name: found[2] ?? found[3] ?? "", value: found[4] ?? "", source: DONE_SOURCES[found[5] ?? ""] ?? refuse(), answers: [] };
          doneNumbers.set(Number(found[1]), closed);
          signature.done.push(closed);
          decision = closed;
          return;
        }
        if (decision === null || !answerLine(decision, line)) return refuse();
        doneWithAnswers.add(decision as SignatureDone);
        return;

      case "Mapped facts":
        if (match(LINE.page)) return;
        if ((found = match(LINE.mapped))) return void signature.bodyAnswers.push({ question: found[2] ?? "", value: found[3] ?? "", quote: found[1] ?? "" });
        // A fact whose value came from a closed decision. The Done group holds its value.
        if ((found = match(LINE.decided))) return void decided.push({ lineNumber: index + 1, number: Number(found[2]), body: found[1] ?? "" });
        return refuse();

      case "Facts with an issue":
      case "No question in this scheme takes these facts":
      case "Facts that a failed unit may take":
      {
        if (!(found = match(LINE.issue))) return refuse();
        const mark = markOf(found[3] ?? "");
        if (mark === "unclear") return refuse("a fact with an issue whose mark does not come after the model's text");
        if (mark === null) return refuse();
        return void signature.issues.push({ section: ISSUE_SECTIONS[section] ?? refuse(), quote: found[1] ?? "", issue: found[2] ?? "", marked: mark });
      }

      case "Not relevant and replaced":
        if (!(found = match(LINE.unused))) return refuse();
        return void signature.unused.push({ quote: found[1] ?? "", value: found[2] ?? null, state: found[3] ?? "" });

      // Each dropped fact has its line here. The Extract line of the Sources gives the count.
      case "Dropped facts":
        return match(LINE.dropped) ? undefined : refuse();

      case "Repaired facts":
        return match(LINE.repaired) ? undefined : refuse();

      default:
        return refuse();
    }
  });


  // reviewText always writes the Decisions section. A text without it is not a whole copy of a review.
  if (!lines.includes("Decisions")) throw new Error("The text has no Decisions section.");
  signature.drops = [...drops].map(([reason, count]) => ({ reason, count }));
  signature.decisions = signature.decisions.map((item) => (item.kind === "answers" ? { ...item, name: answersName(item) } : item));
  // The name of a closed decision is its key in the signature, in place of its number. A closed "answers" decision takes
  // its name and its value from its answer lines only, because its Done line starts with the label of its fact.
  for (const item of signature.done) {
    if (!doneWithAnswers.has(item)) continue;
    item.name = answersName(item);
    item.value = acceptedValue(item.answers);
  }
  for (const item of decided) {
    const closed = doneNumbers.get(item.number);
    if (closed === undefined) throw new SignatureParseError(item.lineNumber, "Mapped facts", "a fact from a closed decision that the Done section has");
    const value = decidedValue(item.body, closed, doneWithAnswers.has(closed));
    if (value === null) throw new SignatureParseError(item.lineNumber, "Mapped facts", "a fact from a closed decision that ends with the value of that decision");
    signature.decided.push({ decision: closed.name, value });
  }
  return sortSignature(signature);
}

// The mark of a fact with an issue, from the rest of its line after the issue: nothing, the mark, or the model's text.
// Null for other text. The copy writes the mark after the model's text. When the model's text ends with the text of the
// mark, the copy cannot tell a marked fact from a fact that is not marked, so the mark is "unclear".
function markOf(rest: string): boolean | "unclear" | null {
  if (rest === "") return false;
  if (rest === MARKED) return true;
  if (!LINE.modelTail.test(rest)) return null;
  return rest.endsWith(MARKED) ? "unclear" : false;
}

const ACCEPTED = /^Accepted\.(?: Your value: (.*)\.)?$/su;

// The value of a closed "answers" decision, as doneLine writes it: each accepted answer with its name, in the order of
// the answer lines.
function acceptedValue(answers: readonly SignatureAnswer[]): string {
  const accepted = answers.flatMap((answer) => {
    const found = ACCEPTED.exec(answer.state);
    return found ? [`${answer.name} = ${found[1] ?? answer.value}`] : [];
  });
  return accepted.length === 0 ? "no answer accepted" : accepted.join(", ");
}

// The value of a decided fact from "<label>: <value>", or null. The value of a decision is the value of its Done line. A
// decided fact of an "answers" decision shows the label of each option, which the Done line does not show. So its value
// starts at the first ": <name> = " of an accepted answer.
function decidedValue(body: string, closed: SignatureDone, answers: boolean): string | null {
  if (!answers) return body.length > closed.value.length + 2 && body.endsWith(`: ${closed.value}`) ? closed.value : null;
  const starts = closed.answers
    .filter((answer) => ACCEPTED.test(answer.state))
    .map((answer) => body.indexOf(`: ${answer.name} = `))
    .filter((at) => at > 0);
  if (starts.length === 0) return null;
  return body.slice(Math.min(...starts) + 2);
}

function answerLine(decision: { answers: SignatureAnswer[] }, line: string): boolean {
  const found = LINE.answer.exec(line);
  if (!found) return false;
  // The copy gives each answer as "text (Name)" or "Name". An answer always has a name, so the name is safe to take.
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
  if ((found = LINE.message.exec(line))) {
    decision.message = found[1] ?? "";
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
    decided: [...signature.decided].sort(byKeys((item) => item.decision, (item) => item.value)),
    issues: [...signature.issues].sort(byKeys((item) => item.section, (item) => item.quote, (item) => item.issue)),
    unused: [...signature.unused].sort(byKeys((item) => item.quote, (item) => item.value ?? "", (item) => item.state)),
    notRead: [...signature.notRead].sort(byKeys((item) => item.file, (item) => String(item.page ?? -1).padStart(6, "0"), (item) => item.reason)),
    visionPages: [...signature.visionPages].sort((a, b) => a - b),
    drops: [...signature.drops].sort(byKeys((item) => item.reason)),
    failedUnits: [...signature.failedUnits].sort(byKeys((item) => item.pages, (item) => item.kind)),
    repairedTexts: signature.repairedTexts,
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
        ...optional("message", item.message),
        ...optional("answers", answersText(item.answers)),
      },
    })),
    ...signature.done.map((item) => ({ label: `Done ${item.name}`, rank: 1, fields: { value: item.value, source: item.source, ...optional("answers", answersText(item.answers)) } })),
    ...signature.decided.map((item) => ({ label: `Decided fact of ${item.decision}`, rank: 2, fields: { value: item.value } })),
    ...signature.bodyAnswers.map((item) => ({ label: `Body answer ${item.question}`, rank: 3, fields: { value: item.value, quote: item.quote } })),
    ...signature.issues.map((item) => ({ label: `Fact with an issue ${JSON.stringify(item.quote)} (${item.section})`, rank: 4, fields: { issue: item.issue, marked: item.marked ? "yes" : "no" } })),
    // The value is in the label, so that two facts of one quote keep their labels when a value changes.
    ...signature.unused.map((item) => ({ label: `Unused fact ${JSON.stringify(item.quote)} value ${shown(item.value)}`, rank: 5, fields: { state: item.state } })),
    ...signature.notRead.map((item) => ({ label: item.page === null ? `File not read ${item.file}` : `Page not read ${item.file} page ${item.page}`, rank: 6, fields: { reason: item.reason } })),
    ...signature.visionPages.map((page) => ({ label: `Vision page ${page}`, rank: 7, fields: {} })),
    ...signature.drops.map((item) => ({ label: `Drops ${item.reason}`, rank: 8, fields: { count: String(item.count) } })),
    ...signature.failedUnits.map((item) => ({ label: `Failed unit, pages ${item.pages}`, rank: 9, fields: { kind: item.kind } })),
    { label: "Repaired texts", rank: 10, fields: { count: String(signature.repairedTexts) } },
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
