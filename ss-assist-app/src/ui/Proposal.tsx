import { useId, type ReactNode } from "react";
import type { Issue, Proposal } from "../domain/proposal";
import { validateProposal } from "../domain/validate-proposal";
import { CheckList, checkSummary } from "./CheckList";
import { Banner } from "./parts/Banner";
import { ConfirmBox, type ConfirmState } from "./parts/ConfirmBox";
import { IssueRow } from "./parts/IssueRow";
import { MethodBadge } from "./parts/MethodBadge";

// One earlier or current proposal in the "This session" strip.
export type SessionItem = { id: string; number: number; title: string };

type ProposalViewProps = {
  proposal: Proposal;
  number: number;
  session: SessionItem[];
  readOnly: boolean;
};

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function Part({ n, title, subtitle, children }: { n: number; title: string; subtitle: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="proposal-part" aria-labelledby={headingId}>
      <div className="proposal-part__header">
        <span className="part-number" aria-hidden="true">
          {n}
        </span>
        <h2 id={headingId} className="proposal-part__title">
          {title}
        </h2>
        <span className="proposal-part__subtitle">{subtitle}</span>
      </div>
      <div className="proposal-part__body">{children}</div>
    </section>
  );
}

function SessionStrip({ items, current }: { items: SessionItem[]; current: string }) {
  return (
    <div role="group" aria-label="This session" className="session-strip">
      <span className="session-strip__label">This session</span>
      {items.map((item) => (
        <span
          key={item.id}
          className="session-chip"
          title={item.title}
          aria-current={item.id === current ? "true" : undefined}
        >
          Proposal {item.number}
          <span className="visually-hidden">{item.title}</span>
        </span>
      ))}
    </div>
  );
}

export type Stage = { name: string; status: string; done: boolean; current: boolean };

export function LoopStrip({ stages }: { stages: Stage[] }) {
  return (
    <ol aria-label="The loop" className="loop-strip">
      {stages.map((stage, index) => (
        <li
          key={stage.name}
          className={stage.done ? "loop-strip__stage loop-strip__stage--done" : "loop-strip__stage"}
          aria-current={stage.current ? "step" : undefined}
        >
          <span className="loop-strip__name">
            {index + 1} {stage.name}
          </span>
          <span className="loop-strip__status">{stage.status}</span>
        </li>
      ))}
    </ol>
  );
}

// The proposal header and parts 2 to 4. Part 1 is ContextPart, in the Context panel.
export function ProposalView({ proposal, number, session, readOnly }: ProposalViewProps) {
  // Validate before anything shows as ready. A proposal with any issue never enables Confirm.
  const issues = validateProposal(proposal);
  const malformed = issues.some((issue) => issue.id === "validate:shape");
  if (malformed) return <MalformedProposal number={number} issues={issues} proposal={proposal} readOnly={readOnly} />;

  const live = readOnly || proposal.environment === "live";
  // A note with the id of a blocking issue is left out, so one id shows one state.
  const blockingIds = new Set(issues.map((issue) => issue.id));
  const notes = proposal.action.issues.filter((issue) => !issue.blocking && !blockingIds.has(issue.id));
  // A check result shows once, in its check row. Its issue keeps the Confirm rule but does not show as a second row.
  const checks = proposal.action.checks;
  const checkIssueIds = new Set((checks ?? []).filter((check) => check.state !== "passed").map((check) => `check:${check.id}`));
  const shownIssues = [...issues, ...notes].filter((issue) => !checkIssueIds.has(issue.id));
  const blocked = issues.some((issue) => issue.blocking);
  const steps = proposal.change.steps;
  const included = steps.filter((step) => step.included).length;

  // Slice 0 has no write path, so every state is blocked. Task 10 and later slices add the enabled state.
  const confirm: ConfirmState =
    included === 0
      ? { kind: "blocked", reason: "Nothing to confirm" }
      : issues.length > 0
        ? { kind: "blocked", reason: "A problem in part 2 blocks sign-off." }
        : { kind: "blocked", reason: "Confirm comes in a later slice." };

  const applyStatus = live
    ? "not available on live"
    : proposal.result
      ? "done"
      : included === 0
        ? "nothing to confirm"
        : issues.length > 0
          ? "blocked"
          : "waiting for Confirm";

  const stages: Stage[] = [
    { name: "Load", status: `${plural(proposal.context.sources.length, "source")} read`, done: true, current: false },
    { name: "Act", status: `${plural(steps.length, "change")} drafted`, done: true, current: false },
    { name: "Apply", status: applyStatus, done: proposal.result !== null, current: proposal.result === null },
  ];

  return (
    <article className="proposal">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Proposal {number}: {proposal.title}
        </h1>
        <SessionStrip items={session} current={proposal.id} />
        <LoopStrip stages={stages} />
      </header>

      {live && <Banner kind="read-only" />}

      <Part n={2} title="Action" subtitle="how the change was produced">
        <MethodBadge method={proposal.action.method} detail={checks ? checkSummary(checks) : undefined} />
        {checks && <CheckList results={checks} notes={proposal.action.checkNotes} />}
        {proposal.action.evidence.length > 0 && (
          <ul className="evidence-list" aria-label="Evidence">
            {proposal.action.evidence.map((item, index) => (
              <li key={index} className="evidence-item">
                <span className="evidence-item__state">{item.kind === "model-reply" ? "Model reply" : item.state}</span>
                <p className="evidence-item__quote">{item.quote}</p>
                {item.kind !== "model-reply" && item.note && <p className="evidence-item__note">{item.note}</p>}
              </li>
            ))}
          </ul>
        )}
        <IssueList issues={shownIssues} blocked={blocked} questions={proposal.action.questions.length} />
      </Part>

      <Part n={3} title="Change" subtitle="the exact thing to sign off">
        {live ? (
          <LiveChange />
        ) : (
          <>
            {steps.length === 0 ? (
              <p className="proposal-part__text">No changes.</p>
            ) : (
              <ol className="step-list" aria-label="Changes">
                {steps.map((step, index) => (
                  <li key={index} className="step-list__item">
                    <span className="step-list__n">{step.n}</span>
                    <span>{step.operation}</span>
                    <code>{step.target}</code>
                  </li>
                ))}
              </ol>
            )}
            <ConfirmBox count={included} environment={proposal.environment} state={confirm} />
          </>
        )}
      </Part>

      <Part n={4} title="Result" subtitle="what happened">
        {proposal.result === null ? (
          <p className="proposal-part__text">Not run</p>
        ) : (
          <ol className="step-list" aria-label="Results">
            {proposal.result.steps.map((result, index) => (
              <li key={index} className="step-list__item">
                <span className="step-list__n">{result.n}</span>
                <span>{result.state}</span>
                {result.newId && <code>{result.newId}</code>}
              </li>
            ))}
          </ol>
        )}
      </Part>
    </article>
  );
}

// Part 3 on live. Slice 0 has no subject, so the text does not name a scheme.
function LiveChange() {
  return (
    <>
      <p className="proposal-part__strong">No change can be signed off here</p>
      <p className="proposal-part__text">Live has no sign-off control, in any proposal, for any user.</p>
    </>
  );
}

// blocked is true when any issue blocks sign-off, also an issue that the list does not show.
function IssueList({ issues, questions, blocked = issues.some((issue) => issue.blocking) }: { issues: Issue[]; questions: number; blocked?: boolean }) {
  return (
    <>
      {issues.length > 0 && (
        <ul className="issue-list" aria-label="Issues">
          {issues.map((issue, index) => (
            <IssueRow key={`${index}:${issue.id}`} issue={issue} />
          ))}
        </ul>
      )}
      {!blocked && (
        <p className="proposal-part__text">
          {questions === 0 ? "No questions for you. No issues block sign-off." : "No issues block sign-off."}
        </p>
      )}
    </>
  );
}

// A proposal outside the contract. Show only its issues and a blocked Confirm.
// It reads no field other than the environment, and only with a guard.
function MalformedProposal({ number, issues, proposal, readOnly }: { number: number; issues: Issue[]; proposal: unknown; readOnly: boolean }) {
  const environment = typeof proposal === "object" && proposal !== null ? (proposal as { environment?: unknown }).environment : undefined;
  const live = readOnly || environment === "live";
  return (
    <article className="proposal">
      <header className="proposal__header">
        <h1 className="proposal__title">Proposal {number}</h1>
      </header>
      {live && <Banner kind="read-only" />}
      <Part n={2} title="Action" subtitle="how the change was produced">
        <IssueList issues={issues} questions={0} />
      </Part>
      <Part n={3} title="Change" subtitle="the exact thing to sign off">
        {live ? (
          <LiveChange />
        ) : (
          <p className="confirm-box__reason">Nothing to confirm</p>
        )}
      </Part>
      <Part n={4} title="Result" subtitle="what happened">
        <p className="proposal-part__text">Not run</p>
      </Part>
    </article>
  );
}

// The proposal panel while a loop runs. It shows the stage that runs now.
export function LoopProgress({ stage, title = "Working on your message" }: { stage: "Load" | "Act"; title?: string }) {
  const loading = stage === "Load";
  const stages: Stage[] = [
    { name: "Load", status: loading ? "reading" : "done", done: !loading, current: loading },
    { name: "Act", status: loading ? "waiting" : "working", done: false, current: !loading },
    { name: "Apply", status: "waiting", done: false, current: false },
  ];
  return (
    <article className="proposal" aria-busy="true">
      <header className="proposal__header">
        <h1 className="proposal__title">{title}</h1>
        <LoopStrip stages={stages} />
      </header>
    </article>
  );
}

// The proposal panel after a loop stopped before it had a proposal. The issue blocks sign-off.
// There is no proposal, so there is no Confirm button.
export function LoopFailure({ stage, issue, readOnly }: { stage: "Load" | "Act"; issue: Issue; readOnly: boolean }) {
  const stages: Stage[] = [
    { name: "Load", status: stage === "Load" ? "stopped" : "done", done: stage !== "Load", current: stage === "Load" },
    { name: "Act", status: stage === "Act" ? "stopped" : "not run", done: false, current: stage === "Act" },
    { name: "Apply", status: "not run", done: false, current: false },
  ];
  return (
    <article className="proposal">
      <header className="proposal__header">
        <h1 className="proposal__title">The loop stopped</h1>
        <LoopStrip stages={stages} />
      </header>
      {readOnly && <Banner kind="read-only" />}
      <Part n={2} title="Action" subtitle="how the change was produced">
        <IssueList issues={[issue]} questions={0} />
      </Part>
      <Part n={3} title="Change" subtitle="the exact thing to sign off">
        {readOnly ? <LiveChange /> : <p className="confirm-box__reason">Nothing to confirm</p>}
      </Part>
      <Part n={4} title="Result" subtitle="what happened">
        <p className="proposal-part__text">Not run</p>
      </Part>
    </article>
  );
}
