import { useEffect, useRef, type ReactNode } from "react";
import type { BuiltItem, SectionFailure, SectionState, SkippedPart } from "../../domain/build/spec-build";
import type { LeftOutCondition } from "../../domain/build/spec-compare";
import { testedAnswers, type ConditionRecord } from "../../domain/build/spec-conditions";
import { testWords } from "../../domain/build/spec-fault-words";
import { nowInBuild, type NowInBuild } from "../../domain/build/spec-old-note";
import { isOpenSection, itemsOf } from "../../domain/build/spec-result";
import type { SpecSection } from "../../domain/build/spec-sections";
import { ALL_CHECKS } from "../../domain/checks/run-checks";
import type { Question, QuestionSet, TableColumn } from "../../domain/question-set/types";
import { callFailureText } from "../../jobs/build/spec-calls";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import { problemText } from "../change-problems";
import { AssistSays } from "../SchemeEditParts";
import { plural } from "../text";
import { Disclosure, ReasonStep } from "./choice-parts";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { LineItem, typeWords, type Line } from "./SpecCorrection";
import { SectionText } from "./SpecText";
import { SpecWords } from "./SpecWords";

// One section of a specification build, in the row of its page (SpecPageList.tsx).

// The condition in words: "MooringName shows when MooredYN is Yes."
function conditionText(record: ConditionRecord): string {
  const tests = testedAnswers(record).map((tested) => `${tested.question} is ${testWords(tested)}`);
  return `${record.target.trim() === "" ? "A question" : record.target} shows when ${tests.join(" and ")}.`;
}

export const recordText = (record: ConditionRecord) => `${conditionText(record)}${record.state === "built" ? "" : ` Not built: ${record.reason}`}`;

// What the build has now for a question that the old note of a section names.
function nowTexts({ text, shows, required, type, options = [], isRemoved }: NowInBuild): string[] {
  if (isRemoved) return [`The build does not have "${text}".`];
  return [
    ...(type === undefined ? [] : [`"${text}" has ${typeWords(type)} as its answer${options.length === 0 ? "" : `, with the answers ${options.join(", ")}`}.`]),
    ...(shows === undefined ? [] : [shows === null ? `"${text}" always shows.` : `"${text}" shows only when ${shows}.`]),
    ...(required === undefined ? [] : [`"${text}" is ${required ? "required" : "optional"}.`]),
  ];
}
// The lines for the note of a section. A fault of this check must not hide the row. The row also has the general line (changedLater),
// because a note can name a question in words that code does not find.
export function oldNoteTexts(state: SectionState, corrections: SpecBuildState["corrections"]): string[] {
  const note = state.state === "built" ? state.notBuilt : state.state === "not-built" ? state.reason : null;
  if (note === null || corrections === undefined) return [];
  try {
    return nowInBuild(note, state.sectionId, corrections).flatMap(nowTexts);
  } catch {
    return [];
  }
}

type RowProps = { section: SpecSection; state: SectionState; asked: readonly string[]; leftOut: readonly LeftOutCondition[]; set: QuestionSet; withOptions: ReadonlySet<string>; changedLater: boolean; nowTexts: readonly string[]; openConditions: readonly ConditionRecord[]; running: boolean; notes: ReactNode; off: boolean; cannotRun: boolean; firstStays: string | undefined; given: string | undefined; onReason: (reason: string | undefined) => void; onRunAgain: () => void };

// withOptions has the names of the questions with options of the person.
// given is the reason of the person for a section that the build leaves out. A section that is built in full keeps its result, so it has
// no "Run again". firstStays says why the last "Run again" of a section that is built in part changed nothing. cannotRun turns "Run again" off, and notes then says why.
export function SectionRow({ section, state, asked, leftOut, set, withOptions, changedLater, nowTexts: now, openConditions, running, notes, off, cannotRun, firstStays, given, onReason, onRunAgain }: RowProps) {
  const leave = useRef<HTMLButtonElement>(null);
  const setBack = useRef<HTMLButtonElement>(null);
  // The two buttons replace each other, so the focus goes to the one that comes.
  const used = useRef(false);
  useEffect(() => {
    if (used.current) (leave.current ?? setBack.current)?.focus();
    used.current = false;
  }, [given]);
  const give = (value: string | undefined) => {
    used.current = true;
    onReason(value);
  };
  const { title } = section;
  const isInPart = state.state === "built" && state.skipped !== undefined;
  const shown = running ? "running" : given !== undefined ? "not-built" : isInPart || (state.state === "built" && state.notBuilt !== null) ? "built-in-part" : state.state;
  const tone = shown === "built" ? "matched" : shown === "not-built" || shown === "built-in-part" ? "choice" : shown === "failed" ? "unresolved" : "";
  const items = itemsOf(state);
  const isProblem = !running && given === undefined && isOpenSection(state);
  const hasNote = (!running && state.state === "not-built") || (state.state === "built" && (state.notBuilt !== null || isInPart));
  const canRunAgain = state.state === "failed" || state.state === "not-built" || isInPart;
  const runButton = (
    <button type="button" className="small-button" disabled={off || cannotRun} aria-label={`${SPEC_BUILD_TEXT.runAgain}: ${title}`} onClick={onRunAgain}>
      {SPEC_BUILD_TEXT.runAgain}
    </button>
  );
  return (
    <li className={`mapping-row${tone === "" ? "" : ` mapping-row--${tone}`}`} aria-label={title}>
      <div className="mapping-row__head">
        <span className="mapping-row__name" tabIndex={isProblem || isInPart ? -1 : undefined} data-section={section.id} data-problem={isProblem ? "" : undefined}>
          {title}
        </span>
        <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{SPEC_BUILD_TEXT.states[shown]}</span>
      </div>
      {!running && state.state === "failed" && <FailureText failure={state.failure} />}
      {!running && state.state === "failed" && <NoteList lead={asked.length === 0 ? SPEC_BUILD_TEXT.lostUnknown : SPEC_BUILD_TEXT.lostQuestions} texts={asked.map((text) => ({ text, words: { sectionId: section.id, about: [text] }, of: text }))} />}
      {state.state === "built" && state.skipped !== undefined && <NoteList lead={SPEC_BUILD_TEXT.skipped} texts={state.skipped.map(skippedText)} />}
      {!running && firstStays !== undefined && <p className="error">{firstStays}</p>}
      {!off && isInPart && cannotRun && <p className="compare__note">{SPEC_BUILD_TEXT.goOnFirst}</p>}
      {!running && state.state === "not-built" && <AssistSays text={state.reason} shortFor={title} />}
      {state.state === "built" && state.notBuilt !== null && (
        <>
          <p className="compare__note">{SPEC_BUILD_TEXT.open}</p>
          <AssistSays text={state.notBuilt} shortFor={title} />
        </>
      )}
      {hasNote && now.length > 0 && <NoteList lead={SPEC_BUILD_TEXT.oldNote} texts={now} />}
      {hasNote && changedLater && <p className="compare__note">{SPEC_BUILD_TEXT.changedLater}</p>}
      {!running &&
        refusedTexts(state).map((text) => (
          <p key={text} className="compare__note">
            {text}
          </p>
        ))}
      {notes}
      {openConditions.map((record) => (
        <p key={record.id} className="compare__note">
          {recordText(record)}
        </p>
      ))}
      {!running && leftOut.length > 0 && <NoteList lead={SPEC_BUILD_TEXT.leftOutConditions} texts={leftOut.map(({ itemId, text, words }) => ({ text: SPEC_BUILD_TEXT.leftOutCondition(text, words), words: { sectionId: section.id, about: [itemId], quotes: [words] }, of: text }))} />}
      <div className="build-actions">
        {items.length > 0 && (
          <Disclosure label={`the ${plural(items.length, "built item", "built items")}`} of={title}>
            {() => (
              <ul className="build-limits">
                {items.map((item, index) => (
                  <li key={index}>
                    {itemText(item, set, withOptions)}
                    {item.kind !== "page" && <SpecWords target={{ sectionId: item.sectionId, about: [item.kind === "column" ? `${item.formName}_${item.column}` : item.formName] }} of={itemText(item, set, withOptions)} />}
                  </li>
                ))}
              </ul>
            )}
          </Disclosure>
        )}
        <SectionText section={section} />
      </div>
      {given === undefined && isOpenSection(state) && <ReasonStep of={title} disabled={off} onReason={give} button={leave} actions={canRunAgain && runButton} />}
      {given === undefined && !isOpenSection(state) && canRunAgain && <div className="export-row">{runButton}</div>}
      {given === undefined && canRunAgain && <p className="compare__note">{SPEC_BUILD_TEXT.runAgainNote}</p>}
      {given !== undefined && (
        <div className="export-row">
          <span className="mapping-row__source">{`Reason: ${given}`}</span>
          <button ref={setBack} type="button" className="small-button" disabled={off} aria-label={`${SPEC_BUILD_TEXT.setBack}: ${title}`} onClick={() => give(undefined)}>
            {SPEC_BUILD_TEXT.setBack}
          </button>
        </div>
      )}
    </li>
  );
}

// The answers that Assist did not add to a list whose options the person gave, in one text for each question.
function refusedTexts(state: SectionState): string[] {
  const refused = "refused" in state ? (state.refused ?? []) : [];
  return [...new Set(refused.map(({ question }) => question))].map((question) => SPEC_BUILD_TEXT.refusedOptions(question, refused.filter((one) => one.question === question).map(({ option }) => option)));
}

function failureTexts(failure: SectionFailure): string[] {
  switch (failure.kind) {
    case "call-failed":
      return [callFailureText(failure)];
    case "unreadable":
      return [SPEC_BUILD_TEXT.unreadable];
    case "empty-reply":
      return [SPEC_BUILD_TEXT.empty];
    case "check-failed":
      return [SPEC_BUILD_TEXT.checkFailed(failure.checkIds.map((id) => ALL_CHECKS.find((check) => check.id === id)?.title ?? id))];
    case "not-applied":
      if (failure.skipped !== undefined && failure.skipped.length > 0) return failure.skipped.map(skippedText);
      return failure.operations.map(({ index, problems }) => `Change ${index + 1}: ${problems.map(problemText).join(" ")}`);
  }
}

const PART_WORDS: Readonly<Record<SkippedPart["what"], string>> = { page: "The page", question: "The question", table: "The table", column: "The question of a table", answer: "The answer", condition: "The condition" };

function skippedText({ what, text, problems, checkIds }: SkippedPart): string {
  const why = checkIds !== undefined ? failureTexts({ kind: "check-failed", checkIds }) : problems.length > 0 ? problems.map(problemText) : [what === "condition" ? "It names a question that the reply gives two times, or that Assist did not use." : "It is for a question that Assist did not use, or that the reply gives two times."];
  return `${PART_WORDS[what]} "${text}". ${[...new Set(why)].join(" ")}`;
}

function NoteList({ lead, texts }: { lead: string; texts: readonly (string | Line)[] }) {
  return (
    <>
      <p className="compare__note">{lead}</p>
      {texts.length > 0 && (
        <ul className="build-limits" aria-label={lead}>
          {texts.map((line, index) => (
            <LineItem key={index} line={line} />
          ))}
        </ul>
      )}
    </>
  );
}

function FailureText({ failure }: { failure: SectionFailure }) {
  return (
    <>
      {failureTexts(failure).map((text) => (
        <p key={text} className="error">
          {text}
        </p>
      ))}
    </>
  );
}

function controlText({ text, formName, controlType, options }: Question | TableColumn, isGiven = false): string {
  const answers = (options ?? []).map(({ value }) => value).join(", ");
  return `"${text ?? ""}" (${formName ?? ""}, ${controlType ?? ""})${answers === "" ? "" : `, with the answers: ${answers}${isGiven ? ` ${SPEC_BUILD_TEXT.givenOptions}` : ""}`}`;
}

// One built item, with the values of the built set.
function itemText(item: BuiltItem, set: QuestionSet, withOptions: ReadonlySet<string>): string {
  const onPage = (pageId: string) => `on the page "${set.questionPages.find((page) => page.questionPageId === pageId)?.pageTitle ?? pageId}"`;
  if (item.kind === "page") return `New page "${set.questionPages.find((page) => page.questionPageId === item.pageId)?.pageTitle ?? item.pageId}"`;
  const question = set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === item.formName);
  if (question === undefined) return item.formName;
  if (item.kind === "option") return `Option "${item.key}" of the question ${item.formName}`;
  if (item.kind === "question") return `Question ${controlText(question, withOptions.has(item.formName))}, ${onPage(item.pageId)}`;
  if (item.kind === "table") return `Table ${controlText(question)}, ${onPage(item.pageId)}`;
  const column = question.columns.find(({ formName }) => formName === item.column);
  return `Column of the table ${item.formName}: ${column === undefined ? item.column : controlText(column, withOptions.has(`${item.formName}_${item.column}`))}`;
}
