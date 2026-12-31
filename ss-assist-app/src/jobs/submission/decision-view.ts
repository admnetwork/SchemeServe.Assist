import { isTickMarks } from "../../domain/ingest/check-mapping";
import type { DeriveRefusal } from "../../domain/ingest/derived";
import { isLongList } from "../../domain/ingest/long-lists";
import type { RowPart } from "../../domain/ingest/manual-rows";
import type { VisionPage } from "../../domain/ingest/page-vision";
import { CLEF_THRESHOLD, listKey, type Decision } from "../../domain/ingest/resolve";
import { factLocation, lineText, tickText } from "../../domain/ingest/review";
import { isPlaceholder } from "../../domain/ingest/set-behaviour";
import type { ShownBecause } from "../../domain/ingest/shown-because";
import { tickAnswer } from "../../domain/ingest/tick-box";
import { DECISION_TEXT, type BecauseCondition, type DecisionView, type IssueFactRef, type PickRow } from "./decision-words";
import type { ListAnswer } from "./list-run";
import { CLEF_REFUSED_TEXT, MAPPING_TEXT } from "./mapping-run";

// The view of one decision of the facts review: its quotes, its notes, its status, and the value that it proposes. Code
// makes each note from fixed text.

function fold(name: string): string {
  return name.toUpperCase();
}

// "_Row#0" gives 1, as a person counts rows. A name with no row suffix gives null.
function rowNumberOf(name: string): number | null {
  const match = /_Row#?(\d+)$/i.exec(name);
  return match === null ? null : Number(match[1]) + 1;
}

// Why code derived no value from a date of the submission (T9f). The decision stays a misfit for Clef and the person.
const DERIVE_REFUSED_TEXT: Readonly<Record<DeriveRefusal, string>> = {
  "value-unparsed": "The value is not an exact date or an exact year, so code worked out no answer.",
  "not-in-quote": "The date or the year is not in the quote of the fact, so code worked out no answer.",
  "after-reference": "The date is after the inception date, so code worked out no answer.",
  "options-unparsed": "Code could not read every option as a number or a range, so it worked out no answer.",
  "no-option-fits": "The value that code worked out fits no option.",
  "many-options-fit": "The value that code worked out fits more than one option.",
  "year-without-inception": "With a year alone, code counts from the inception year, and no inception date is known. So code worked out no answer.",
  "previous-address":
    "The question asks about a previous address. Code works out 0 only when one fact gives the year that the business started, and another fact gives the same year for the start at this address. So code worked out no answer.",
};

// asking: the call with the full list is not done.
export type ListState = ListAnswer | { kind: "asking" };

// What the call with the full list gave, and in how many parts the list went. The reason of a suggestion is the derived note.
function listNotes(state: ListState | undefined): string[] {
  if (state === undefined) return [DECISION_TEXT.longList];
  if (state.kind === "asking") return [DECISION_TEXT.listAsking];
  const notes = {
    suggested: () => [],
    none: () => [DECISION_TEXT.listNone(state.kind === "none" ? state.reason : "")],
    refused: () => [DECISION_TEXT.listRefused],
    failed: () => [state.kind === "failed" && state.failure === "too-large" ? DECISION_TEXT.listTooLarge : DECISION_TEXT.listFailed],
  }[state.kind]();
  if (state.parts > 1) notes.push(DECISION_TEXT.listParts(state.parts));
  if (state.parts > 1 && state.missed > 0 && state.kind !== "failed") notes.push(DECISION_TEXT.listMissed(state.missed));
  return notes;
}

// The row view of a decision. The quotes are the spans that code found in the submission. Every note is fixed text.
export function decisionView(
  decision: Decision,
  context: {
    text: string;
    facts: ReadonlyMap<string, { quote: string; quoteParts?: readonly string[]; label?: string }>;
    labels: ReadonlyMap<string, ReadonlyMap<string, string>>;
    invalid: ReadonlyMap<string, string>;
    clefFailed: ReadonlySet<string>;
    // The answers from the full list of a long list, by listKey (slice 13 Task 49).
    lists?: ReadonlyMap<string, ListState>;
    // The pages that the vision model read (Task 18c).
    visionPages?: readonly VisionPage[];
  },
): DecisionView {
  const quotes = decision.factIds.flatMap((factId) => {
    const fact = context.facts.get(factId);
    if (fact === undefined) return [];
    const { quote: span, excerpt, vision, places } = factLocation(context.text, fact, context.visionPages);
    return [
      {
        factId,
        text: excerpt,
        locator: span === null ? null : lineText(span),
        ...(vision === undefined ? {} : { vision }),
        ...(places === undefined ? {} : { places }),
      },
    ];
  });
  // Task 9ai: the facts with an issue on the question, each with its label and the line of its quote.
  const issueFacts: IssueFactRef[] = (decision.issueFacts ?? []).flatMap((factId) => {
    const fact = context.facts.get(factId);
    if (fact === undefined) return [];
    const { quote: span, excerpt } = factLocation(context.text, fact, context.visionPages);
    return [{ factId, label: fact.label ?? factId, line: span === null ? null : span.line, ...(span?.file === undefined ? {} : { file: span.file }), quote: excerpt }];
  });
  const notes: string[] = [];
  // The name of an "answers" decision is the label of its fact, not the name of a question.
  let message: string | null = decision.kind === "answers" ? null : (context.invalid.get(fold(decision.name)) ?? null);
  const { derived } = decision;
  switch (decision.kind) {
    case "misfit":
      // A value that code derived shows its calculation in place of the misfit note (T9f).
      if (derived === null || derived.by === "list") notes.push(decision.asked === true || decision.control.kind === "no-options" ? decision.message : decision.control.kind === "tick" ? `The value is ${decision.value}. ${decision.message}` : `The value ${decision.value} fits no option.`);
      break;
    case "derive":
      if (derived === null) notes.push(decision.message);
      break;
    case "gate":
      notes.push(decision.message);
      // A closed gate waits for nothing (Task 9y). Its facts show in the review as the check places them.
      if (decision.closed === null) notes.push(`Waiting for this answer: ${decision.targets.map((target) => `${target.name} shows when the answer is ${target.gateValue}`).join(", ")}.`);
      break;
    case "conflict":
      notes.push(decision.message);
      break;
    case "required":
      // Task 9ai: a question with a fact that the row can show names the fact in its own line, not "No fact" (review O3).
      if (issueFacts.length === 0) notes.push(DECISION_TEXT.noFact);
      if (decision.inPlay === "unknown") notes.push(DECISION_TEXT.possibly);
      break;
    case "invalid":
      message = decision.coreMessage;
      break;
    // Task 9w: the reason, the amount in the submission, and the model's value. The calculation is the derived note.
    case "of-which":
      notes.push(decision.message);
      notes.push(`${decision.whole === null ? "" : `Amount in the submission: ${decision.whole}. `}Value from the model: ${decision.value}.`);
      if (derived === null) notes.push(DECISION_TEXT.noOfWhichPart);
      break;
    // Task 9aa: each answer of the fact is a row of its own.
    case "answers":
      notes.push(decision.message);
      break;
    // Task 9l: the reason. The model's conversion is the derived note.
    case "conversion":
      notes.push(decision.message);
      break;
  }
  message = decision.refused ?? message;
  // An accepted derived value that code now works out to another value opens again (review of T9f). The draft keeps
  // the accepted value until the person decides. The note shows the label of an option, as the row does.
  if (decision.derivedStale && derived !== null) {
    const label = decision.formName === null ? undefined : context.labels.get(fold(decision.formName))?.get(derived.value);
    notes.push(`Worked out again: now ${label ?? derived.value}`);
  }
  if (derived !== null) notes.push(derived.by === "list" ? DECISION_TEXT.listReason(derived.note) : derived.note);
  else if (decision.derivedRefused !== null) notes.push(DERIVE_REFUSED_TEXT[decision.derivedRefused]);
  const { clef, closed, convention } = decision;
  // A scheme convention shows its value and its basis (Task 9u). The note shows the label of an option, as the row does.
  if (convention !== null) {
    const label = decision.formName === null ? undefined : context.labels.get(fold(decision.formName))?.get(convention.value);
    notes.push(DECISION_TEXT.conventionNote(label ?? convention.value, convention.basis));
  }
  // Why a misfit or a gate has no proposal of Clef: a long list, or a Clef call that failed.
  if ((decision.kind === "misfit" || decision.kind === "gate") && clef === null) {
    if (decision.control.kind === "options" && isLongList(decision.control.options)) notes.push(...listNotes(decision.kind === "misfit" ? context.lists?.get(listKey(decision)) : undefined));
    else if (decision.kind === "misfit" && decision.control.kind !== "tick" && isTickMarks(decision.value)) notes.push(DECISION_TEXT.tickMarks);
    else if (decision.clefRefused !== null) notes.push(CLEF_REFUSED_TEXT[decision.clefRefused]);
    else if (context.clefFailed.has(decision.key)) notes.push(MAPPING_TEXT.clefFailed);
  }
  if (clef !== null && !clef.preselected) notes.push(DECISION_TEXT.underThreshold(Math.round(CLEF_THRESHOLD * 100)));
  let status: DecisionView["status"];
  const proposed = derived?.value ?? clef?.option ?? convention?.value ?? null;
  if (decision.refused !== undefined) status = "refused";
  else if (closed === null) status = derived !== null ? "derived-chose" : clef?.preselected ? "clef-chose" : convention !== null ? "convention-chose" : "needs-you";
  else if (closed.source === "clef" || closed.source === "derived" || closed.source === "convention") status = "accepted";
  else status = proposed !== null && closed.answers.some((answer) => fold(answer.value) !== fold(proposed)) ? "changed" : "answered";
  // A placeholder, such as "-select-", is never offered as an option.
  const parts: RowPart[] = decision.parts.map((part) =>
    part.control.kind === "options" ? { ...part, control: { kind: "options", options: part.control.options.filter((option) => !isPlaceholder(option)) } } : part,
  );
  return {
    name: decision.name,
    kind: decision.kind,
    text: decision.text,
    formName: decision.formName,
    rowNumber: rowNumberOf(decision.name),
    parts,
    noOptions: decision.control.kind === "no-options",
    message,
    // Two causes can give the same note. The row shows it one time (P30 of slice 19).
    notes: [...new Set(notes)],
    status,
    open: closed === null,
    quotes,
    clef,
    derived,
    convention,
    labels: decision.formName === null ? undefined : context.labels.get(fold(decision.formName)),
    // A conflict of a misfit and a fitted answer has no values to offer, so the row shows every option (review R1 of 9q).
    // A tick box has its own control for its two states.
    choices: decision.kind === "conflict" && decision.control.kind !== "tick" && decision.values.length > 0 ? decision.values : undefined,
    ...(decision.kind === "answers" ? { picks: decision.picks.map((pick) => pickRow(pick, context.labels)) } : {}),
    ...(decision.shownBecause === undefined ? {} : { because: becauseOf(decision.shownBecause, context) }),
    ...(issueFacts.length === 0 ? {} : { issueFacts }),
  };
}

// The row of one answer of an "answers" decision (Task 9aa). A value shows the label of its option.
function pickRow(pick: Extract<Decision, { kind: "answers" }>["picks"][number], labels: ReadonlyMap<string, ReadonlyMap<string, string>>): PickRow {
  const own = pick.formName === null ? undefined : labels.get(fold(pick.formName));
  const shown = (value: string) => own?.get(value) ?? value;
  // The accepted answer of a tick box is the stored form of the model's word, so the row shows that word.
  const given = (value: string) => (tickAnswer(pick.value) === value ? pick.value : tickText(shown(value)));
  return {
    key: pick.key,
    name: pick.name,
    text: pick.text,
    formName: pick.formName,
    value: shown(pick.value),
    conversion: pick.conversion,
    state: pick.state,
    issue: pick.issue,
    done: pick.done,
    given: pick.given.length === 0 ? null : pick.given.map((answer) => given(answer.value)).join(", "),
    parts: pick.parts,
  };
}

// The reason of a decision for its row (Task 9s). A fact gets its label and the line of its quote. A fact that the
// review does not have gives no source.
function becauseOf(shown: ShownBecause, context: Parameters<typeof decisionView>[1]): BecauseCondition[][] {
  return shown.map((branch) =>
    branch.map((condition): BecauseCondition => {
      const { source } = condition;
      if (source === null || source.kind !== "fact") return { ...condition, source };
      const fact = context.facts.get(source.factId);
      if (fact === undefined) return { ...condition, source: null };
      const span = factLocation(context.text, fact, context.visionPages).quote;
      return { ...condition, source: { kind: "fact", factId: source.factId, label: fact.label ?? source.factId, line: span === null ? null : span.line, ...(span?.file === undefined ? {} : { file: span.file }) } };
    }),
  );
}
