import { useId, type ReactNode, type Ref } from "react";
import type { Issue, Operation, Proposal, ReadBackRow, Step, StepResult } from "../domain/proposal";
import { validateProposal } from "../domain/validate-proposal";
import { CheckList, checkSummary } from "./CheckList";
import { useDebug } from "./debug";
import { EnvTag } from "./EnvTag";
import { Chevron, StageIcon, type StageState } from "./icons";
import { plainCell } from "../jobs/scheme/plain-read-back";
import { Banner } from "./parts/Banner";
import { ConfirmBox, type ConfirmState, type PublishInBox } from "./parts/ConfirmBox";
import { IssueRow } from "./parts/IssueRow";
import { MethodBadge } from "./parts/MethodBadge";
import { PanelHeader } from "./parts/PanelHeader";
import type { ModelProgress } from "../jobs/usage/model-progress";
import { StepDiff, Value } from "./StepDiff";
import { isStepIncluded, type PlainCoverage, type PlainCoverageGroup, type PlainEdit } from "../jobs/scheme/scheme-edit-proposal";
import { insurerLabel } from "../jobs/scheme/plain-values";
import { changeCount } from "../jobs/scheme/plain-change";
import type { PlannedChanges } from "../jobs/scheme/planned-changes";
import {
  AssistSays,
  ChangeTiles,
  PlainChangeList,
  PlannedChangesSection,
  PUBLISH_AFTER_SAVE,
  PUBLISH_ORDER,
  publishText,
  RESULT_LABEL,
  ResultSummary,
  saveText,
  stepOrderText,
} from "./SchemeEditParts";
import type { ConfirmProgress } from "../jobs/useConfirm";
import { WorkingLine } from "./parts/WorkingLine";
import type { FromChat } from "./useLoop";
import { OFF_TEXT } from "../jobs/off";

// One earlier or current proposal in the "This session" strip.
export type SessionItem = { id: string; number: number; title: string };

export type GetQuote = { open: () => void; off: boolean; offReason?: string };

type ProposalViewProps = {
  proposal: Proposal;
  number: number;
  session: SessionItem[];
  // Selects a proposal of the "This session" strip.
  onSelect?: (id: string) => void;
  readOnly: boolean;
  // The step numbers that the person left out, and the change of an include control. LoopWorkspace keeps them in
  // useLoop, so they stay when this view mounts again.
  leftOut?: ReadonlySet<number>;
  onInclude?: (n: number, included: boolean) => void;
  // The Confirm handler. Only a proposal that Assist can apply has one. Confirm is enabled only with it.
  onConfirm?: () => void;
  // The run of the steps after Confirm. Its result replaces proposal.result in part 4.
  progress?: ConfirmProgress;
  // Opens the scheme of the proposal again. Part 4 offers it when the run says to load again.
  onLoadAgain?: () => void;
  // Opens the Published version of the scheme. Part 4 offers it when a publish step is "failed" or its outcome is unknown,
  // because the Published set may not be what the person expects. It only reads.
  onReadPublished?: () => void;
  // "Get quote" of part 4 (slice 13 Task 47). It shows only when the read-back of a publish step passed, in a session that
  // can write. It opens a form and writes nothing. off is true while it cannot open one. offReason says why.
  getQuote?: GetQuote;
  // A reason that blocks Confirm for now, such as another run that is going. It applies after the issue checks.
  waitReason?: string;
  // The count of the sources in Context, when Context is not that of the proposal, such as an open case.
  sourceCount?: number;
  // The plain words of a scheme edit. With them and Debug off, the view shows the change in plain words, as design
  // A02 does, and keeps the model reply, the raw diff, and the targets for Debug.
  plain?: PlainEdit;
  // The coverage of the request kind of a scheme edit. Absent when the request names no kind.
  coverage?: PlainCoverage;
  // The list of planned changes of a scheme edit with more than one change. Part 3 shows it above the current change.
  // It is read-only.
  planned?: PlannedChanges;
  // The plain label of a read-back field. Only a scheme edit gives one.
  fieldLabel?: (field: string) => string;
  // What the write does, in the Confirm box. A status change gives it (artboards C04 and C05).
  confirmText?: ReactNode;
  // A line below the title that says what the person must decide, with a link to it.
  needed?: ReactNode;
  // The consequences block of a status change, after the step in part 3. Plan Task 11 supplies it.
  consequences?: ReactNode;
  // Present when the chat made the proposal (slice 13 Task 16). Its words show directly above Confirm.
  fromChat?: FromChat;
  // A view of the result after the step results, such as the status before and after of a status change.
  resultDetail?: ReactNode;
};

const NONE_LEFT_OUT: ReadonlySet<number> = new Set();

// The operations that can make the platform send emails. The Confirm box shows the email warning for them on labs and
// beta (artboard C05). A new quote sends emails when the scheme sets EmailOnCreation (slice 5 spec A8). An adjustment
// runs the same notifications (QA/BLL/CaseRecordCreationService.cs:819, :2158). A renewal goes through the same
// ProcessQuoteRequest (:286-290), so it runs them too.
export const EMAIL_OPERATIONS: ReadonlySet<Operation> = new Set<Operation>(["case.set-status", "quote.create", "quote.adjust", "quote.renew"]);

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

const USED_WORDS = { case: "a case", submission: "a submission" } as const;

// The messages of the person that made the change, and a note when the chat used a case or a submission. A text in a case or a
// submission can lead the model, so the person checks the change before Confirm.
// The height of the box shows about 10 lines, so a longer text needs a scroll.
const isLong = (text: string): boolean => text.length > 600 || text.split("\n").length > 8;

function ChatOrigin({ fromChat: { words, answered, notNamed = [], used, kind } }: { fromChat: FromChat }) {
  return (
    <div className="chat-origin">
      <p className="proposal-part__text">
        {kind === "status" ? "The chat started this change, because of these words of yours" : `The chat started this change. It used ${answered === undefined ? "only " : ""}these words of yours`}
        {answered === undefined ? ":" : kind === "status" ? " and the question that you answered:" : ", and the question that you answered:"}
      </p>
      <ul className="chat-origin__words" aria-label="Your words for this change">
        {words.map((text, index) => (
          <li key={index}>{text}</li>
        ))}
      </ul>
      {answered !== undefined && (
        <figure className="chat-origin__question" aria-label="The question that you answered">
          <figcaption>The chat wrote this question. Check that the change has only what you chose{isLong(answered) ? ". The text is long, so scroll in the box to read all of it:" : ":"}</figcaption>
          <blockquote tabIndex={0}>{answered}</blockquote>
        </figure>
      )}
      {notNamed.length > 0 && (
        <p className="chat-origin__used">
          Your words do not name the page {notNamed.map((title) => `"${title}"`).join(" or ")}. Assist chose it for the new question. Check that it is the right page.
        </p>
      )}
      {used.length > 0 && (
        <p className="chat-origin__used">
          The chat used {used.map((name) => USED_WORDS[name]).join(" and ")} in this conversation. Check that the change is what you asked for, and that it holds no personal data.
        </p>
      )}
    </div>
  );
}

// One numbered part of the proposal column. The ingest column uses it too.
// titleRef is for a view that gives the focus to the title.
export function Part({ n, title, subtitle, titleRef, children }: { n: number; title: string; subtitle: string; titleRef?: Ref<HTMLHeadingElement> | undefined; children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="proposal-part" aria-labelledby={headingId}>
      <div className="proposal-part__header">
        <span className="part-number" aria-hidden="true">
          {n}
        </span>
        <h2 id={headingId} ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="proposal-part__title">
          {title}
        </h2>
        <span className="proposal-part__subtitle">{subtitle}</span>
      </div>
      <div className="proposal-part__body">{children}</div>
    </section>
  );
}

// Each chip selects its proposal. The conversation has no proposal links, so this strip is the way back to an earlier
// proposal. Without onSelect, each chip is a plain label.
function SessionStrip({ items, current, onSelect }: { items: SessionItem[]; current: string; onSelect?: (id: string) => void }) {
  return (
    <div role="group" aria-label="This session" className="session-strip">
      <span className="session-strip__label">This session</span>
      {items.map((item) => {
        const props = {
          className: "session-chip",
          title: item.title,
          "aria-current": item.id === current ? ("true" as const) : undefined,
        };
        const content = (
          <>
            Proposal {item.number}
            <span className="visually-hidden">{item.title}</span>
          </>
        );
        return onSelect ? (
          <button key={item.id} type="button" {...props} onClick={() => onSelect(item.id)}>
            {content}
          </button>
        ) : (
          <span key={item.id} {...props}>
            {content}
          </span>
        );
      })}
    </div>
  );
}

// The name of each step operation in plain words.
const OPERATION_LABEL: Readonly<Record<Operation, string>> = {
  create: "Create",
  update: "Update",
  delete: "Delete",
  "question-set.save": "Save the question set",
  "question-set.publish": "Publish the saved set",
  "scheme.add-insurer": "Add an insurer to the scheme",
  "case.set-status": "Set the case status",
  "quote.create": "Create the quote",
  "quote.adjust": "Create the adjustment",
  "quote.renew": "Create the renewal",
  "case.attach-file": "Attach the file",
  "rules.update": "Change the rule test values",
  "ratings.replace": "Change the system ids in the ratings",
  "endorsements.update": "Change the endorsement tokens",
  "email-templates.update": "Change the email template tokens",
  "notes.move": "Move the notes to the new system ids",
};

// The reason on a blocked Confirm when no problem blocks it and Assist has no way to apply the proposal.
export const NO_APPLY = OFF_TEXT.noApply;
export const LIVE_READ_ONLY = "Live is read-only";

// The risk group names of a publish step, for the raw view.
function riskGroupText(values: Step["before"]): string {
  const names = values?.riskGroups;
  if (!Array.isArray(names)) return "Not read";
  return names.length === 0 ? "None" : names.join(", ");
}

// One change row in part 3. A save step shows its diff rows. A publish step shows the risk groups before and after,
// and its include control. Step 1 of a scheme edit cannot be left out.
// After Confirm the include control is locked, because the run already used the choice.
function StepRow({ step, included, locked, onInclude }: { step: Step; included: boolean; locked: boolean; onInclude: (included: boolean) => void }) {
  const label = OPERATION_LABEL[step.operation] ?? step.operation;
  const comments = step.comment ? step.comment.split("\n") : [];
  return (
    <li className={included ? "step-row" : "step-row step-row--left-out"} aria-label={`Step ${step.n}: ${label}`}>
      <div className="step-row__head">
        <span className="step-list__n">{step.n}</span>
        <span className="step-row__label">{label}</span>
        <code className="step-row__target">{step.target}</code>
        {step.operation === "question-set.publish" && (
          <label className="step-row__include">
            <input type="checkbox" checked={included} disabled={locked} onChange={(event) => onInclude(event.target.checked)} />
            <span className="visually-hidden">Include step {step.n}</span>
            <span aria-hidden="true">Include</span>
          </label>
        )}
      </div>
      {step.dependsOn && step.dependsOn.length > 0 && (
        <p className="step-row__depends">Depends on step {step.dependsOn.join(", ")}</p>
      )}
      {step.operation === "question-set.publish" ? (
        <dl className="step-row__groups">
          <dt>Risk groups before</dt>
          <dd>{riskGroupText(step.before)}</dd>
          <dt>Risk groups after</dt>
          <dd>{riskGroupText(step.after)}</dd>
        </dl>
      ) : step.operation === "question-set.save" ? (
        <StepDiff n={step.n} before={step.before} after={step.after} />
      ) : step.operation === "case.set-status" ? (
        <StatusStepValues step={step} />
      ) : null}
      {comments.length > 0 && (
        <ul className="step-row__comments" aria-label={`Notes on step ${step.n}`}>
          {comments.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

type PlainStepRowProps = {
  step: Step;
  included: boolean;
  // True when the step depends on a step that is left out, so it does not run.
  notIncluded: boolean;
  plain: PlainEdit;
  debug: boolean;
  result: StepResult | undefined;
};

// One save step of a scheme edit as a card, as B02 "Change row" shows it: the number, the operation, the state, where
// it lands, and the change in plain words. After Confirm the result takes the place of the state, as in A10.
// Debug adds the target, the raw diff with its paths, and the notes with page ids.
// The build differs from B02 in one place: "Lands on" names the question set, or the scheme insurers for an add of an
// insurer, not the scheme id and page id, so that no id shows with Debug off. Publish is not a card: its step is in
// the Confirm box, as A02 shows.
function PlainStepRow({ step, included, notIncluded, plain, debug, result }: PlainStepRowProps) {
  const label = OPERATION_LABEL[step.operation] ?? step.operation;
  const state = result ? RESULT_LABEL[result.state] : notIncluded ? "Not included" : included ? "Included" : "Left out";
  const stateClass = result ? result.state.replace(" ", "-") : notIncluded ? "not-included" : included ? "included" : "left-out";
  const failedChecks = step.checks.filter((check) => !check.passed).length;
  const comments = step.comment ? step.comment.split("\n") : [];
  return (
    <li className={included && !notIncluded ? "step-row" : "step-row step-row--left-out"} aria-label={`Step ${step.n}: ${label}`}>
      <div className="step-row__head">
        <span className="step-row__n">{step.n}</span>
        <span className="step-row__label">{label}</span>
        <span className="step-row__state">
          <span className={`state-label state-label--${stateClass}`}>{state}</span>
        </span>
      </div>
      <div className="step-row__lands">
        <span className="step-row__lands-label">Lands on</span>
        <EnvTag environment={step.destination.environment} />
        <span>{LANDS_ON[step.operation] ?? "Saved question set"}</span>
        {debug && <code className="step-row__target">{step.target}</code>}
      </div>
      {step.dependsOn && step.dependsOn.length > 0 && <p className="step-row__depends">Depends on step {step.dependsOn.join(", ")}</p>}
      {VALUE_LINES.has(step.operation) ? <RuleValues step={step} /> : <PlainChangeList change={plain.change} />}
      {step.checks.length > 0 && (
        <span className={failedChecks === 0 ? "check-pill check-pill--passed" : "check-pill check-pill--failed"}>
          {failedChecks === 0 ? "Checks passed" : `${failedChecks} ${failedChecks === 1 ? "check did" : "checks did"} not pass`}
        </span>
      )}
      {debug && (
        <div className="step-row__debug">
          <StepDiff n={step.n} before={step.before} after={step.after} />
          {comments.length > 0 && (
            <ul className="step-row__comments" aria-label={`Notes on step ${step.n}`}>
              {comments.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

// Where a step of a scheme edit lands, other than the saved question set.
const LANDS_ON: Partial<Record<Operation, string>> = {
  "scheme.add-insurer": "Scheme insurers",
  "rules.update": "Scheme rules",
  "ratings.replace": "Scheme ratings",
  "endorsements.update": "Scheme endorsements",
  "email-templates.update": "Scheme email templates",
  "notes.move": "Notes of the scheme",
};

// The steps that show their values before and after as lines (RuleValues), not as a change of the set.
const VALUE_LINES: ReadonlySet<Operation> = new Set<Operation>(["rules.update", "ratings.replace", "endorsements.update", "email-templates.update", "notes.move"]);

// The rule test values of a rules step (slice 15 Task 6): each rule, condition, and field, with the value before from the
// record and the value after. Code made both from the record, never from model text. The ratings step (slice 15 Task 8)
// shows each changed name of each rating in the same form. The endorsement and email template steps (Task 9) use it too:
// each token with a short part of the record around it, before and after.
function RuleValues({ step }: { step: Step }) {
  const keys = Object.keys(step.after ?? {});
  return (
    <ul className="step-row__comments" aria-label={`${step.operation === "ratings.replace" ? "Rating" : "Rule"} changes of step ${step.n}`}>
      {keys.map((key) => (
        <li key={key}>
          {key}: {String(step.before?.[key] ?? "")} to {String(step.after?.[key] ?? "")}
        </li>
      ))}
    </ul>
  );
}

// The Debug detail of the Publish step in the Confirm box: the target, the dependency, the risk groups, and the notes.
function PublishDebug({ step }: { step: Step }) {
  const comments = step.comment ? step.comment.split("\n") : [];
  return (
    <div className="step-row__debug">
      <code className="step-row__target">{step.target}</code>
      {step.dependsOn && step.dependsOn.length > 0 && <p className="step-row__depends">Depends on step {step.dependsOn.join(", ")}</p>}
      <dl className="step-row__groups">
        <dt>Risk groups before</dt>
        <dd>{riskGroupText(step.before)}</dd>
        <dt>Risk groups after</dt>
        <dd>{riskGroupText(step.after)}</dd>
      </dl>
      {comments.length > 0 && (
        <ul className="step-row__comments" aria-label={`Notes on step ${step.n}`}>
          {comments.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Where a status step lands, and the status before and after. Before is the record's status from the read before the
// change. It never comes from model text (status-proposal.ts).
function StatusStepValues({ step }: { step: Step }) {
  return (
    <>
      <div className="step-row__lands">
        <span className="step-row__lands-label">Lands on</span>
        <EnvTag environment={step.destination.environment} />
        <span>Latest record of the case</span>
      </div>
      <div className="status-step">
        <span className="status-step__label">Before</span>
        <span role="group" aria-label="Before" className="find-case__tag">
          {String(step.before?.status ?? "")}
        </span>
        <span className="status-step__label">After</span>
        <span role="group" aria-label="After" className="find-case__tag status-step__after">
          {String(step.after?.status ?? "")}
        </span>
      </div>
    </>
  );
}

export type Stage = {
  name: string;
  status: string;
  done: boolean;
  current: boolean;
  // The mark of the stage, when it is not that of done or current: a run in progress, a block, a stop, or nothing to do.
  state?: Exclude<StageState, "done" | "waiting">;
  // The work of the stage that has a place of its own on the page, each as a link to that place.
  links?: { text: string; onPress: () => void }[];
};

const stageState = ({ done, current, state }: Stage): StageState => (done ? "done" : (state ?? (current ? "waiting" : "none")));

export function LoopStrip({ stages }: { stages: Stage[] }) {
  return (
    <ol aria-label="The loop" className="loop-strip">
      {stages.map((stage, index) => (
        <li
          key={stage.name}
          className={["loop-strip__stage", stage.done && "loop-strip__stage--done", !stage.done && stage.state && `loop-strip__stage--${stage.state}`].filter(Boolean).join(" ")}
          aria-current={stage.current ? "step" : undefined}
        >
          <StageIcon state={stageState(stage)} />
          <span className="loop-strip__name">
            {index + 1} {stage.name}
          </span>
          <span className="loop-strip__status">{stage.status}</span>
          {stage.links?.map(({ text, onPress }) => (
            <button key={text} type="button" className="loop-strip__link" onClick={onPress}>
              {text}
            </button>
          ))}
          {index < stages.length - 1 && <Chevron open={false} />}
        </li>
      ))}
    </ol>
  );
}

// How a finished run ended, for the strip. A result alone does not mean that each step is done.
// steps holds the results of the included steps only, because a step that the person left out does not run.
function stoppedText(steps: readonly StepResult[]): string | undefined {
  const step = steps.find(({ state }) => state !== "done");
  return step && `${step.state} at step ${step.n}`;
}

// The proposal header and parts 2 to 4. Part 1 is ContextPart, in the Context panel.
export function ProposalView({
  proposal,
  number,
  session,
  readOnly,
  leftOut = NONE_LEFT_OUT,
  onInclude,
  onConfirm,
  progress,
  onLoadAgain,
  onReadPublished,
  getQuote,
  waitReason,
  sourceCount,
  plain,
  coverage,
  planned,
  fieldLabel,
  confirmText,
  needed,
  consequences,
  fromChat,
  resultDetail,
  onSelect,
}: ProposalViewProps) {
  const { debug } = useDebug();
  // Validate before anything shows as ready. A proposal with any issue never enables Confirm.
  const issues = validateProposal(proposal, { readOnly });
  const malformed = issues.some((issue) => issue.id === "validate:shape");
  if (malformed) return <MalformedProposal number={number} issues={issues} readOnly={readOnly} />;

  // A note with the id of a blocking issue is left out, so one id shows one state.
  const blockingIds = new Set(issues.map((issue) => issue.id));
  const notes = proposal.action.issues.filter((issue) => !issue.blocking && !blockingIds.has(issue.id));
  // A check result shows once, in its check row. Its issue keeps the Confirm rule but does not show as a second row.
  const checks = proposal.action.checks;
  const checkIssueIds = new Set((checks ?? []).filter((check) => check.state !== "passed").map((check) => `check:${check.id}`));
  const shownIssues = [...issues, ...notes].filter((issue) => !checkIssueIds.has(issue.id));
  const blocked = issues.some((issue) => issue.blocking);
  const steps = proposal.change.steps;
  // A publish step that the change requires stays included, whatever the include control holds.
  const isIncluded = (step: Step) => isStepIncluded(step, leftOut, plain);
  const included = steps.filter(isIncluded).length;
  const include = (n: number, value: boolean) => onInclude?.(n, value);

  // Confirm is enabled only for a valid proposal with included steps and a handler, in a session that can write.
  // The reason names the first issue that blocks sign-off, such as a failed fail check. After Confirm the box says
  // Confirmed, so the button cannot start a second run.
  const firstBlocking = issues.find((issue) => issue.blocking);
  const result = progress?.kind === "finished" ? progress.run.result : proposal.result;
  const confirm: ConfirmState = progress
    ? { kind: "confirmed" }
    : included === 0
      ? { kind: "blocked", reason: "Nothing to confirm" }
      : firstBlocking
        ? { kind: "blocked", reason: firstBlocking.title }
        : issues.length > 0 || !onConfirm
          ? { kind: "blocked", reason: NO_APPLY }
          : waitReason
            ? { kind: "blocked", reason: waitReason }
            : { kind: "enabled", onConfirm };

  const stopped = result
    ? stoppedText(
        result.steps.filter(({ n }) => {
          const step = steps.find((item) => item.n === n);
          return step === undefined || isIncluded(step);
        }),
      )
    : undefined;
  const applyStatus = readOnly
    ? "not available on live"
    : progress?.kind === "running"
      ? "running"
      : result
        ? (stopped ?? "done")
        : included === 0
          ? "nothing to confirm"
          : issues.length > 0
            ? "blocked"
            : "waiting for Confirm";

  const applyState: Stage["state"] = stopped ? "stopped" : readOnly || included === 0 ? "none" : progress?.kind === "running" ? "busy" : issues.length > 0 ? "blocked" : undefined;

  // A scheme edit keeps the model reply, the change as JSON, for Debug.
  const evidence = plain && !debug ? proposal.action.evidence.filter((item) => item.kind !== "model-reply") : proposal.action.evidence;
  const stepByN = new Map(steps.map((step) => [step.n, step]));
  // In the plain view of a scheme edit, the Publish step sits in the Confirm box, as design A02 shows. Debug adds its
  // target, risk groups, and notes there. Publish is step 2, or the last step on a hidden scheme (slice 15 Task 13).
  const publishStep = plain ? steps.find((step) => step.operation === "question-set.publish") : undefined;
  const publishResult = publishStep ? result?.steps.find((item) => item.n === publishStep.n) : undefined;
  const publishIncluded = publishStep !== undefined && isIncluded(publishStep);
  const publishRequired = plain?.publishRequired;
  const publishBox: PublishInBox | undefined = publishStep && {
    text: `${publishText(publishStep)} ${plain?.publishOrder ?? (publishRequired === undefined ? PUBLISH_ORDER : PUBLISH_AFTER_SAVE)}`,
    n: publishStep.n,
    of: steps.length,
    included: publishIncluded,
    locked: progress !== undefined,
    ...(publishRequired === undefined ? {} : { required: publishRequired }),
    onInclude: (value) => include(publishStep.n, value),
    state: publishResult
      ? { label: RESULT_LABEL[publishResult.state], kind: publishResult.state.replace(" ", "-") }
      : publishIncluded
        ? { label: "Included", kind: "included" }
        : { label: "Left out", kind: "left-out" },
    detail: debug ? <PublishDebug step={publishStep} /> : undefined,
  };
  // A publish step with an unknown outcome may have published part of the set, and a failed one published a set that
  // does not match. So part 4 offers to read the Published set for both.
  const publishToCheck =
    progress?.kind === "finished" &&
    progress.run.result.steps.some(
      (item) => (item.state === "outcome unknown" || item.state === "failed") && stepByN.get(item.n)?.operation === "question-set.publish",
    );
  const publishPassed =
    progress?.kind === "finished" &&
    progress.run.result.steps.some((item) => item.state === "done" && item.check === "matches" && stepByN.get(item.n)?.operation === "question-set.publish");
  const dependsOnLeftOut = (step: Step) =>
    (step.dependsOn ?? []).some((n) => {
      const other = stepByN.get(n);
      return other !== undefined && !isIncluded(other);
    });

  const stages: Stage[] = [
    { name: "Load", status: `${plural(sourceCount ?? proposal.context.sources.length, "source")} read`, done: true, current: false },
    // A scheme edit counts business changes. Save and Publish are its steps.
    { name: "Act", status: `${plural(plain ? changeCount(plain.change) : steps.length, "change")} drafted`, done: true, current: false },
    { name: "Apply", status: applyStatus, done: result !== null && !stopped, current: result === null, state: applyState },
  ];

  return (
    <article className="proposal">
      <PanelHeader>
        <h1 className="proposal__title" tabIndex={-1}>
          Proposal {number}: {proposal.title}
        </h1>
        <SessionStrip items={session} current={proposal.id} onSelect={onSelect} />
        <LoopStrip stages={stages} />
        {needed}
      </PanelHeader>

      {readOnly && <Banner kind="read-only" />}

      <Part n={2} title="Action" subtitle="how the change was produced">
        <MethodBadge method={proposal.action.method} detail={checks ? checkSummary(checks) : undefined} />
        {checks && <CheckList results={checks} notes={proposal.action.checkNotes} />}
        {coverage && <CoverageSection coverage={coverage} />}
        {plain?.modelReason !== undefined && <AssistSays text={plain.modelReason} />}
        {evidence.length > 0 && (
          <ul className="evidence-list" aria-label="Evidence">
            {evidence.map((item, index) => (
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

      <Part n={3} title="Change" subtitle={plain && result ? "what was signed off" : "the exact thing to sign off"}>
        {planned && <PlannedChangesSection list={planned} />}
        {readOnly ? (
          <>
            <LiveChange />
            {fromChat && <ChatOrigin fromChat={fromChat} />}
          </>
        ) : (
          <>
            {steps.length === 0 ? (
              <p className="proposal-part__text">No changes.</p>
            ) : plain ? (
              <>
                <ChangeTiles pages={plain.change.pages} questions={plain.change.questions} changes={changeCount(plain.change)} />
                <p className="proposal-part__text">{stepOrderText(steps.length)}</p>
                <ol className="step-list" aria-label="Changes">
                  {steps.map((step, index) =>
                    step !== publishStep ? (
                      <PlainStepRow
                        key={index}
                        step={step}
                        included={isIncluded(step)}
                        notIncluded={dependsOnLeftOut(step)}
                        plain={plain}
                        debug={debug}
                        result={result?.steps.find((item) => item.n === step.n)}
                      />
                    ) : step !== steps.at(-1) ? (
                      // Publish runs before other steps, as on a visible scheme (slice 15 Task 13). A line keeps the run
                      // order. Its control stays in the Confirm box.
                      <li key={index} className="step-row" aria-label={`Step ${step.n}: Publish`}>
                        {`Step ${step.n}: publish (in the Confirm box below)`}
                      </li>
                    ) : null,
                  )}
                </ol>
              </>
            ) : (
              <ol className="step-list" aria-label="Changes">
                {steps.map((step, index) => (
                  // This view has no plain words, so it is never a scheme edit, and no step here is a required Publish. A
                  // scheme edit shows the Publish step in the Confirm box, with Debug on or off.
                  <StepRow key={index} step={step} included={isIncluded(step)} locked={progress !== undefined} onInclude={(value) => include(step.n, value)} />
                ))}
              </ol>
            )}
            {consequences}
            {fromChat && <ChatOrigin fromChat={fromChat} />}
            <ConfirmBox
              count={included}
              environment={proposal.environment}
              state={confirm}
              unit={plain ? "step" : "change"}
              save={plain && publishStep ? saveText(changeCount(plain.change), proposal.environment) : undefined}
              publish={publishBox}
              others={plain && publishStep ? steps.filter((step) => step !== publishStep && step.n !== 1).map(({ n, operation }) => ({ n, name: OPERATION_LABEL[operation] ?? operation })) : undefined}
              text={confirmText}
              emails={steps.some((step) => EMAIL_OPERATIONS.has(step.operation))}
            />
          </>
        )}
      </Part>

      <Part n={4} title="Result" subtitle="what happened">
        {progress?.kind === "running" ? (
          <WorkingLine text={APPLYING} live={false} className="proposal-part__text" />
        ) : result === null ? (
          <p className="proposal-part__text">Not run</p>
        ) : (
          <>
            {plain && <ResultSummary results={result.steps} />}
            <ol className="step-list" aria-label="Results">
              {result.steps.map((stepResult, index) => (
                <ResultRow key={index} result={stepResult} step={steps.find((step) => step.n === stepResult.n)} />
              ))}
            </ol>
            {resultDetail}
            {result.readBack.length > 0 && (
              <ReadBackTable rows={result.readBack} label={plain && !debug ? fieldLabel : undefined} value={(field, value) => readBackValue(field, value, plain)} />
            )}
            {/* Notes of the run that are not step results, such as a lock that Assist could not release. */}
            {progress?.kind === "finished" &&
              progress.run.notes?.map((note, index) => (
                <p key={index} className="proposal-part__text">
                  {note}
                </p>
              ))}
            {debug && progress?.kind === "finished" && progress.run.debugNotes && progress.run.debugNotes.length > 0 && (
              <ul className="step-result__details" aria-label="Debug notes">
                {progress.run.debugNotes.map((note, index) => (
                  <li key={index}>{note}</li>
                ))}
              </ul>
            )}
            {progress?.kind === "finished" && progress.run.loadAgain && onLoadAgain && (
              <button type="button" className="small-button" onClick={onLoadAgain}>
                Load again
              </button>
            )}
            {publishToCheck && onReadPublished && (
              <button type="button" className="small-button" onClick={onReadPublished}>
                {READ_PUBLISHED}
              </button>
            )}
            {publishPassed && !readOnly && getQuote && <GetQuoteButton {...getQuote} />}
          </>
        )}
      </Part>
    </article>
  );
}

// The matches of one coverage list, by page. Each match that is not covered shows its reason.
function CoverageList({ label, groups }: { label: string; groups: PlainCoverageGroup[] }) {
  return (
    <>
      <p className="coverage__label">{label}</p>
      <ul className="coverage__list" aria-label={label}>
        {groups.map((group, index) => (
          <li key={index} className="coverage__page">
            <span className="coverage__page-name">{group.page}</span>
            <ul className="coverage__items">
              {group.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item.reason === undefined ? item.text : `${item.text}: ${item.reason}`}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}

// The coverage of the request kind (slice 2a Task 1): a summary, then the matches that are not covered and the
// matches that the planned changes cover. Code finds the matches. The model text never sets them.
function CoverageSection({ coverage }: { coverage: PlainCoverage }) {
  const headingId = useId();
  return (
    <section className="coverage" aria-labelledby={headingId}>
      <h3 id={headingId} className="coverage__title">
        Coverage
      </h3>
      <p className="proposal-part__text">{coverage.summary}</p>
      {coverage.notCovered.length > 0 && <CoverageList label="Not covered" groups={coverage.notCovered} />}
      {coverage.covered.length > 0 && <CoverageList label="Covered" groups={coverage.covered} />}
    </section>
  );
}

const APPLYING = "Assist is applying the change.";
export const READ_PUBLISHED = "Read the published set";

export const GET_QUOTE_TEXT = {
  button: "Get quote",
} as const;

function GetQuoteButton({ open, off, offReason }: GetQuote) {
  const reasonId = useId();
  return (
    <>
      <button type="button" className="small-button" disabled={off} aria-describedby={offReason === undefined ? undefined : reasonId} onClick={open}>
        {GET_QUOTE_TEXT.button}
      </button>
      {offReason !== undefined && (
        <p id={reasonId} className="proposal-part__text">
          {offReason}
        </p>
      )}
    </>
  );
}

// The plain words of a read-back result.
const CHECK_LABEL: Readonly<Record<NonNullable<StepResult["check"]>, string>> = {
  matches: "Read-back: matches",
  differs: "Read-back: differs",
};

// One step result in part 4: its state, its message lines, and its read-back result. Text from Core shows as plain
// text only. The first message line is the result. Each other line is a detail, such as one error from Core.
function ResultRow({ result, step }: { result: StepResult; step: Step | undefined }) {
  const label = step ? (OPERATION_LABEL[step.operation] ?? step.operation) : "";
  const [first, ...details] = result.message ? result.message.split("\n") : [];
  return (
    <li className="step-result" aria-label={`Step ${result.n}: ${label}`}>
      <div className="step-result__head">
        <span className="step-list__n">{result.n}</span>
        <span className="step-result__label">{label}</span>
        <span className={`step-result__state step-result__state--${result.state.replace(" ", "-")}`}>{result.state}</span>
        {result.newId && <code>{result.newId}</code>}
      </div>
      {first !== undefined && <p className="step-result__message">{first}</p>}
      {details.length > 0 && (
        <ul className="step-result__details" aria-label={`Details of step ${result.n}`}>
          {details.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}
      {result.check && <p className="step-result__check">{CHECK_LABEL[result.check]}</p>}
    </li>
  );
}

// A read-back value in plain words. The insurer of a risk group shows by its name in the scheme's loaded list.
function readBackValue(field: string, value: unknown, plain: PlainEdit | undefined): string {
  if (plain && /^riskGroups\[.*\] \/ defaultInsurer$/.test(field)) return insurerLabel(value, plain.insurers);
  return plainCell(value);
}

// The read-back rows: each difference between the intended value and the value that the record holds.
// With a label, the rows show in plain words: the field by its label, and no JSON. Debug shows the paths.
// A10 also has a Comparison column. The build lists the differences only, so each row would say "Differs".
function ReadBackTable({
  rows,
  label,
  value = plainCell,
}: {
  rows: readonly ReadBackRow[];
  label?: (field: string) => string;
  value?: (field: string, value: unknown) => string;
}) {
  if (label) {
    return (
      <div className="step-diff__scroll" role="region" aria-label="Read-back" tabIndex={0}>
        <table className="step-diff" aria-label="Read-back differences">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Intended</th>
              <th scope="col">Read back</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>{label(row.field)}</td>
                <td>{value(row.field, row.intended)}</td>
                <td>{value(row.field, row.readBack)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="step-diff__scroll" role="region" aria-label="Read-back" tabIndex={0}>
      <table className="step-diff" aria-label="Read-back differences">
        <thead>
          <tr>
            <th scope="col">Path</th>
            <th scope="col">Intended</th>
            <th scope="col">Read back</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <td>
                <code className="step-diff__path">{row.field}</code>
              </td>
              <td>
                <Value value={row.intended} present={row.intended !== undefined} />
              </td>
              <td>
                <Value value={row.readBack} present={row.readBack !== undefined} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Part 3 in a read-only session, which is local dev on live. The text does not name a scheme.
function LiveChange() {
  return (
    <>
      <p className="proposal-part__strong">No change can be signed off here</p>
      <p className="proposal-part__text">In local dev, live has no sign-off control, in any proposal.</p>
      <p className="confirm-box__reason">{LIVE_READ_ONLY}</p>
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
// It reads no field of the proposal.
function MalformedProposal({ number, issues, readOnly }: { number: number; issues: Issue[]; readOnly: boolean }) {
  return (
    <article className="proposal">
      <PanelHeader>
        <h1 className="proposal__title">Proposal {number}</h1>
      </PanelHeader>
      {readOnly && <Banner kind="read-only" />}
      <Part n={2} title="Action" subtitle="how the change was produced">
        <IssueList issues={issues} questions={0} />
      </Part>
      <Part n={3} title="Change" subtitle="the exact thing to sign off">
        {readOnly ? (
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

// The proposal panel while a loop runs. It shows the stage that runs now. startedAt is the start of the run, which the
// loop view keeps. The working line counts from it, so its time does not reset when the panel mounts again. With the progress
// of its model call, the line is a live region, so that a screen reader hears each phase.
export function LoopProgress({ stage, title = "Working on your message", startedAt, progress }: { stage: "Load" | "Act"; title?: string; startedAt: number; progress?: ModelProgress }) {
  const loading = stage === "Load";
  const stages: Stage[] = [
    { name: "Load", status: loading ? "reading" : "done", done: !loading, current: loading, state: "busy" },
    { name: "Act", status: loading ? "waiting" : "working", done: false, current: !loading, state: loading ? undefined : "busy" },
    { name: "Apply", status: "waiting", done: false, current: false },
  ];
  return (
    <article className="proposal">
      <PanelHeader>
        <h1 className="proposal__title">
          <WorkingLine text={title} as="span" live={progress !== undefined} startedAt={startedAt} progress={progress} />
        </h1>
        <LoopStrip stages={stages} />
      </PanelHeader>
    </article>
  );
}

// The proposal panel after a loop stopped before it had a proposal. The issue blocks sign-off.
// There is no proposal, so there is no Confirm button.
export function LoopFailure({ stage, issue, readOnly }: { stage: "Load" | "Act"; issue: Issue; readOnly: boolean }) {
  const stages: Stage[] = [
    { name: "Load", status: stage === "Load" ? "stopped" : "done", done: stage !== "Load", current: stage === "Load", state: "stopped" },
    { name: "Act", status: stage === "Act" ? "stopped" : "not run", done: false, current: stage === "Act", state: stage === "Act" ? "stopped" : undefined },
    { name: "Apply", status: "not run", done: false, current: false },
  ];
  return (
    <article className="proposal">
      <PanelHeader>
        <h1 className="proposal__title">The loop stopped</h1>
        <LoopStrip stages={stages} />
      </PanelHeader>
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
