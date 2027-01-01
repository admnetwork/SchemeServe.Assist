import { useEffect, useRef, type ReactNode } from "react";
import type { EnvironmentName } from "../../domain/environments";
import { compareVerdicts, coreReasons, failureGroups, notCheckedGroups, rateText, type SetCheck } from "../../domain/synthetic/bulk-check";
import type { GeneratorData } from "../../domain/synthetic/make-sets";
import { reasonsOf, VERDICT_TEXT } from "../../domain/synthetic/outcome-words";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import type { BulkCheck } from "./useBulkCheck";

// The press and the result of the bulk check (slice 13 Task 40). A message of SchemeServe shows as plain text only.

// off is the reason that the check waits for other work, or undefined.
export type BulkControl = BulkCheck & { off?: string };

const TITLE = "Check with SchemeServe";
const DISAGREE = "Assist and SchemeServe disagree";
const FAILURES = "Failures by question";
const NOT_CHECKED = "Not checked";
const NO_VERDICT = "Sets with no verdict of Assist to compare";

const setsText = (sets: readonly number[]): string => `${plural(sets.length, "set", "sets")}: ${sets.join(", ")}`;

export function BulkResult({ check, data, environment }: { check: BulkControl; data: GeneratorData; environment: EnvironmentName }) {
  const { target, problem, running, run, off, start, stop } = check;
  const line = useRef<HTMLParagraphElement>(null);
  const wasRunning = useRef(running);
  // The stop button goes at the end of the run. When it had the focus, the focus goes to the result.
  useEffect(() => {
    if (wasRunning.current && !running && document.activeElement === document.body) line.current?.focus({ preventScroll: true });
    wasRunning.current = running;
  }, [running]);
  if (target === undefined) return null;
  const count = target.sets.length;
  const isWorking = run !== null && run.working !== null;
  const progress = isWorking ? `SchemeServe is checking answer set ${run.working} of ${count}.${run.stopping ? " The check stops after this set." : ""}` : "";
  return (
    <section className="export-card" aria-label={TITLE}>
      <h2 className="export-card__title">{TITLE}</h2>
      {problem !== null ? (
        <p>{problem}</p>
      ) : (
        <>
          <p>
            Assist sends {plural(count, "answer set", "answer sets")} to SchemeServe on {environment}, one at a time. This includes the answers that you typed. Do not use real data. SchemeServe checks them with its published question set. It keeps a copy of each check. It makes no case.
          </p>
          {off !== undefined && !running && <p className="synthetic__hint">{off}</p>}
          <div className="export-row">
            {/* The button stays during the run, so that it keeps the focus. A late press on Stop also cannot start a run. */}
            <button type="button" className="primary-button primary-button--small" disabled={off !== undefined && !running} aria-disabled={running || off !== undefined} onClick={() => !running && start()}>
              Check {plural(count, "set", "sets")}
            </button>
            {running && (
              <button type="button" className="small-button" aria-disabled={run?.stopping === true} onClick={stop}>
                Stop the check
              </button>
            )}
          </div>
        </>
      )}
      {/* A screen reader reads the one line below. It stays in the page, so it says the progress and the end. */}
      {isWorking && (
        <div aria-hidden="true">
          <WorkingLine text={progress} startedAt={run.startedAt} live={false} />
        </div>
      )}
      <p ref={line} role="status" tabIndex={-1} className={isWorking ? "visually-hidden" : "compare__status"}>
        {isWorking ? progress : run === null ? "" : `${rateText(run.checks)}.${run.ended === null ? "" : ` ${run.ended}`}`}
      </p>
      {run !== null && run.checks.length > 0 && <Details checks={run.checks} data={data} />}
    </section>
  );
}

function List({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <h3 className="synthetic__label">{label}</h3>
      <ul className="synthetic__list" aria-label={label}>
        {children}
      </ul>
    </>
  );
}

function Details({ checks, data }: { checks: readonly SetCheck[]; data: GeneratorData }) {
  const names = { set: data.set, texts: data.rules.questionTexts };
  const { disagree, open, agreed } = compareVerdicts(checks);
  const failures = failureGroups(checks, names);
  const missed = notCheckedGroups(checks);
  const verdicts = (check: SetCheck & { kind: "checked" }) =>
    `Answer set ${check.set.number}: Assist says ${VERDICT_TEXT[check.set.answers.verdict].label}. SchemeServe says ${VERDICT_TEXT[check.result.status === "Valid" ? "valid" : "invalid"].label}.`;
  return (
    <>
      {disagree.length > 0 && (
        <List label={DISAGREE}>
          {disagree.map((check) => (
            <li key={check.set.number}>
              <span>{verdicts(check)}</span>
              <ul>
                {(check.result.status === "Valid" ? reasonsOf(check.set.answers) : coreReasons(check, names)).map(({ name, text }, index) => (
                  <li key={index}>
                    {name !== null && <code>{name}</code>} <span>{text}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </List>
      )}
      {disagree.length === 0 && agreed > 0 && <p>Assist and SchemeServe agree on {agreed === 1 ? "the 1 set" : `each of the ${agreed} sets`} that they both judged.</p>}
      {open.length > 0 && (
        <List label={NO_VERDICT}>
          {open.map((check) => (
            <li key={check.set.number}>{verdicts(check)}</li>
          ))}
        </List>
      )}
      {failures.length > 0 && (
        <>
          <h3 className="synthetic__label">{FAILURES}</h3>
          <div className="export-table">
            <table aria-label={FAILURES}>
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">What SchemeServe says</th>
                  <th scope="col">Sets</th>
                </tr>
              </thead>
              <tbody>
                {failures.map(({ name, text, isKnown, reason, sets }) => (
                  <tr key={JSON.stringify([name, reason])}>
                    <td>
                      {name === null ? "(none)" : <code>{name}</code>}
                      {text !== null && <div>{text}</div>}
                      {name !== null && !isKnown && <div className="synthetic__hint">The question set has no question with this name.</div>}
                    </td>
                    <td>{reason}</td>
                    <td>{setsText(sets)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {missed.length > 0 && (
        <List label={NOT_CHECKED}>
          {missed.map(({ reason, sets }) => (
            <li key={reason}>
              {sets.length === 1 ? "Answer set" : "Answer sets"} {sets.join(", ")}: {reason}
            </li>
          ))}
        </List>
      )}
    </>
  );
}
