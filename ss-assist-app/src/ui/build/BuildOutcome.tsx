import { useEffect, useId, useRef, type Ref } from "react";
import type { ActurisCoverage, CoverageKind, OpenGroup } from "../../domain/build/acturis-coverage";
import type { ActurisResult } from "../../domain/build/acturis-result";
import type { BuildChoices } from "../../domain/build/choices";
import { UNIT_STATES, type UnitState } from "../../domain/build/coverage";
import { SHEET_NAMES, type ActurisSource, type FailedUnit } from "../../domain/build/units";
import { plural } from "../text";
import { setQuestion, setRefusedRow } from "./choice-edits";
import { Disclosure, ReasonForm } from "./choice-parts";
import type { Change } from "./ChoicesView";

// The result of the choices (slice 11 Task 25): the size of the built set, the coverage, the rows that failed, and the
// answer to "can the import go on" with each reason. It shows counts and groups, never a list of all the rows. Task 15
// adds the view of the built set and the import.

export const OUTCOME_TEXT = {
  title: "Result",
  size: ({ pages, questions, columns }: ActurisResult["build"]["size"]) => `${plural(questions, "question", "questions")} and ${plural(columns, "column", "columns")} on ${plural(pages, "page", "pages")}.`,
  bytes: (bytes: number) => `The question set has ${number(Math.ceil(bytes / 1000))} KB.`,
  lookups: (count: number) => `${plural(count, "lookup", "lookups")} for the long lists.`,
  rows: ({ counts, total }: ActurisCoverage["questions"]) => `${number(counts.built)} of ${number(total)} rows built, ${number(counts["not-built"])} not built, ${number(counts.failed)} failed.`,
  ready: "Nothing blocks the import.",
  blocked: (count: number) => `${plural(count, "problem blocks", "problems block")} the import.`,
  noReference: "The fixed pages of the reference scheme are not in these counts.",
  notes: "Assist changed these defaults. They do not block the import:",
  open: "Rows, answers, and triggers that are not built",
  failed: "Rows that failed",
  failedLead: "A row that failed blocks the import. You can mark it as not built, with a reason.",
  answerRows: (count: number) => `It has ${plural(count, "answer row", "answer rows")}.`,
  triggers: (count: number) => `Assist builds no trigger. This row has ${plural(count, "trigger", "triggers")}.`,
  buildAgain: "Set back",
} as const;

const KIND_NAMES: Readonly<Record<CoverageKind, string>> = { question: "Question rows", answer: "Answer rows of long lists", trigger: "Triggers" };
const STATE_NAMES: Readonly<Record<UnitState, string>> = { built: "Built", merged: "Merged", "not-built": "Not built", failed: "Failed" };

function number(value: number): string {
  return value.toLocaleString("en-GB");
}

// The one line that tells the effect of each change. It stays in view while the person scrolls.
// While the build is stopped, the result is the last good build, so no text says that the import can go on.
export function BuildStatus({ result: { build, coverage, importState }, stopped, focus }: { result: ActurisResult; stopped: boolean; focus?: Ref<HTMLParagraphElement> }) {
  const importText = !importState.canImport ? ` ${OUTCOME_TEXT.blocked(importState.reasons.length)}` : stopped ? "" : ` ${OUTCOME_TEXT.ready}`;
  return (
    <p ref={focus} tabIndex={-1} role="status" aria-label="Result of the choices" className={`banner ${importState.canImport && !stopped ? "banner--all-done" : "banner--stop"}`}>
      {`${OUTCOME_TEXT.size(build.size)} ${OUTCOME_TEXT.rows(coverage.questions)}${importText}`}
    </p>
  );
}

export function BuildOutcome({ result, stopped }: { result: ActurisResult; stopped: boolean }) {
  const titleId = useId();
  const { build, coverage, problems, importState } = result;
  const notes = problems.filter((problem) => !problem.blocks);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {OUTCOME_TEXT.title}
      </h2>
      {importState.canImport ? (
        !stopped && <p className="compare__note">{OUTCOME_TEXT.ready}</p>
      ) : (
        <div className="error">
          <p className="build-limits__lead">{OUTCOME_TEXT.blocked(importState.reasons.length)}</p>
          <ul className="build-limits" aria-label="Reasons that block the import">
            {importState.reasons.map(({ text }, index) => (
              <li key={`${index}:${text}`}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="compare__note">
        {`${OUTCOME_TEXT.size(build.size)} ${OUTCOME_TEXT.lookups(build.lookups.length)} ${OUTCOME_TEXT.bytes(build.size.bytes)}${build.fixedPages === undefined ? ` ${OUTCOME_TEXT.noReference}` : ""}`}
      </p>
      {notes.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{OUTCOME_TEXT.notes}</p>
          <ul className="build-limits" aria-label="Defaults that Assist changed">
            {notes.map(({ message }) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="export-table">
        <table aria-label="Coverage">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col" className="export-table__number">
                Total
              </th>
              {UNIT_STATES.map((state) => (
                <th key={state} scope="col" className="export-table__number">
                  {STATE_NAMES[state]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {([["question", coverage.questions], ["answer", coverage.answers], ["trigger", coverage.triggers]] as const).map(([kind, { total, counts }]) => (
              <tr key={kind}>
                <th scope="row">{KIND_NAMES[kind]}</th>
                <td className="export-table__number mono">{number(total)}</td>
                {UNIT_STATES.map((state) => (
                  <td key={state} className="export-table__number mono">
                    {number(counts[state])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <OpenGroups groups={coverage.openGroups} />
    </section>
  );
}

// The open units by reason, and the questions of each reason when the person opens it. One question can have thousands of
// answer rows, so each question is one line with a count.
function OpenGroups({ groups }: { groups: readonly OpenGroup[] }) {
  const byReason = new Map<string, OpenGroup[]>();
  for (const group of groups) {
    const key = JSON.stringify([group.kind, group.state, group.reason]);
    const list = byReason.get(key);
    if (list === undefined) byReason.set(key, [group]);
    else list.push(group);
  }
  if (byReason.size === 0) return null;
  return (
    <>
      <h3 className="export-card__label">{OUTCOME_TEXT.open}</h3>
      <ul className="build-list" aria-label={OUTCOME_TEXT.open}>
        {[...byReason].map(([key, list]) => {
          const [{ kind, state, reason }] = list;
          const total = list.reduce((sum, group) => sum + group.count, 0);
          return (
            <li key={key} className="build-item">
              <p className="compare__note">{`${KIND_NAMES[kind]}, ${STATE_NAMES[state].toLowerCase()}: ${number(total)}. Reason: ${reason ?? ""}`}</p>
              <Disclosure label={`the list of ${plural(list.length, "row", "rows")}`}>
                {() => (
                  <ul className="build-list">
                    {list.map((group) => (
                      <li key={group.questionId}>{`${placeText(group)}${kind === "question" ? "" : `: ${number(group.count)}`}`}</li>
                    ))}
                  </ul>
                )}
              </Disclosure>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function placeText({ part, question, sheet, row }: Pick<OpenGroup, "part" | "question" | "sheet" | "row">): string {
  return [...[part, question].filter((text) => text !== ""), `row ${row} of the sheet "${SHEET_NAMES[sheet]}"`].join(" / ");
}

// The rows that failed with no choice: the rows that the reader refused, and the questions that the build cannot place.
// The list keeps a row after the person marks it, so that the person can set it back.
export function FailedRows({ source, defaults, choices, onChange }: { source: ActurisSource; defaults: ActurisResult; choices: BuildChoices; onChange: Change }) {
  const titleId = useId();
  const rows = defaults.coverage.openGroups.filter((group) => group.kind === "question" && group.state === "failed");
  if (rows.length === 0) return null;
  const refused = new Map(source.failed.map((unit) => [unit.id, unit]));
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {OUTCOME_TEXT.failed}
      </h2>
      <p className="compare__note">{OUTCOME_TEXT.failedLead}</p>
      <ul className="mapping-list" aria-label={OUTCOME_TEXT.failed}>
        {rows.map((group) => {
          const id = group.questionId;
          const unit = refused.get(id);
          const question = choices.questions[id];
          const given = unit === undefined ? (question?.kind === "leave-out" ? question.reason : undefined) : choices.refusedRows?.[id];
          const set = (reason: string | undefined) =>
            onChange((old) => (unit === undefined ? setQuestion(old, id, reason === undefined ? undefined : { kind: "leave-out", reason }) : setRefusedRow(old, id, reason)));
          return <FailedRow key={id} group={group} unit={unit} given={given} onSet={set} />;
        })}
      </ul>
    </section>
  );
}

// unit is the row that the reader refused. It is undefined for a question that the build cannot place. given is the reason of
// the person for a row that the build leaves out.
function FailedRow({ group, unit, given, onSet }: { group: OpenGroup; unit: FailedUnit | undefined; given: string | undefined; onSet: (reason: string | undefined) => void }) {
  const reason = useRef<HTMLInputElement>(null);
  const setBack = useRef<HTMLButtonElement>(null);
  // The form and the button replace each other, so the focus goes to the one that comes.
  const used = useRef(false);
  useEffect(() => {
    if (used.current) (reason.current ?? setBack.current)?.focus();
    used.current = false;
  }, [given]);
  const set = (value: string | undefined) => {
    used.current = true;
    onSet(value);
  };
  const name = placeText(group);
  return (
    <li className={`mapping-row ${given === undefined ? "mapping-row--unresolved" : "mapping-row--choice"}`} aria-label={name}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{name}</span>
        <span className={`mapping-pill mapping-pill--${given === undefined ? "unresolved" : "choice"}`}>{given === undefined ? STATE_NAMES.failed : STATE_NAMES["not-built"]}</span>
      </div>
      <p className="compare__note">{group.reason}</p>
      {unit !== undefined && unit.answerRows.length > 0 && <p className="compare__note">{OUTCOME_TEXT.answerRows(unit.answerRows.length)}</p>}
      {unit !== undefined && unit.triggers.length > 0 && (
        <>
          <p className="compare__note">{OUTCOME_TEXT.triggers(unit.triggers.length)}</p>
          <Disclosure label="the triggers" of={name}>
            {() => (
              <ul className="build-limits build-triggers">
                {unit.triggers.map((trigger, index) => (
                  <li key={`${index}:${trigger}`}>{trigger}</li>
                ))}
              </ul>
            )}
          </Disclosure>
        </>
      )}
      {given === undefined ? (
        <ReasonForm of={name} onReason={set} input={reason} />
      ) : (
        <div className="export-row">
          <span className="mapping-row__source">{`Reason: ${given}`}</span>
          <button ref={setBack} type="button" className="small-button" aria-label={`${OUTCOME_TEXT.buildAgain}: ${name}`} onClick={() => set(undefined)}>
            {OUTCOME_TEXT.buildAgain}
          </button>
        </div>
      )}
    </li>
  );
}
