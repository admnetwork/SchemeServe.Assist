import { Fragment } from "react";
import { JobIcon } from "./icons";

// The empty proposal column, from the Main artboard. "Update rules" opens the rules view of a scheme. "Quote a case from
// a submission" opens the submission drop of a scheme. The other cards stay inactive until a later slice.

const STARTING_POINTS = [
  {
    title: "Change a scheme",
    icon: "pencil",
    example: "“Add a question on the Business activities page of Tradesman Liability.”",
    reads: "Reads the scheme and its triggers",
  },
  {
    title: "Update rules",
    icon: "list",
    example: "See every rule of a scheme in run order, its warnings, and test the rules on a case.",
    reads: "Reads the rules, the insurers, the Published set, the endorsement library, and the document templates",
  },
  {
    title: "Copy a scheme between environments",
    icon: "compare",
    example: "“Copy Marine Cargo Annual from live to dev.”",
    reads: "Reads the source, read only",
  },
  {
    title: "Quote a case from a submission",
    icon: "page",
    example: "“Quote this broker presentation on Tradesman Liability.”",
    reads: "Reads the attachment and the scheme",
  },
  {
    title: "Renew a policy",
    icon: "again",
    example: "“Renew Marlowe Joinery, they had a claim in March.”",
    reads: "Reads the case, answers and claims",
  },
] as const;

const LOOP = [
  { step: "1 Load", text: "Assist reads data for context." },
  { step: "2 Act", text: "Code or a model turns the context into a proposed change." },
  { step: "3 Apply", text: "You sign off the exact change. Assist writes it." },
] as const;

const PARTS = [
  { number: 1, name: "Context", text: "What was read, and what was not." },
  { number: 2, name: "Action", text: "How the change was produced: method, coverage, evidence, questions." },
  { number: 3, name: "Change", text: "The exact thing to sign off, with one Confirm." },
  { number: 4, name: "Result", text: "What happened, change by change, with a read-back." },
] as const;

const RULES_TITLE = "Update rules";
const SUBMISSION_TITLE = "Quote a case from a submission";

// The import starting point, slice 7 Task 6 and artboard E07. It shows only with onImport: with no scheme open, in
// a session that can write.
const IMPORT_POINT = {
  title: "Import a scheme bundle",
  icon: "down",
  example: "Starts with no scheme open.",
  reads: "Reads the files of an export in the browser",
} as const;

// The "Build from a source" starting point, slice 11 Task 7. It is the one card for both sources: an Acturis workbook
// and a written specification (Task 22). It shows after "Change a scheme", and only with onBuild, with the rule of
// the import point: no scheme open, in a session that can write.
const BUILD_POINT = {
  title: "Build from a source",
  icon: "table",
  example: "Drop an Acturis workbook or a written specification. Starts with no scheme open.",
  reads: "Reads the source, and builds a new question set for review",
} as const;

// onRules makes the "Update rules" card active. onSubmission makes the "Quote a case from a submission" card active.
// Without them, every card is inactive. onImport adds the active "Import a scheme bundle" card. onBuild adds the active "Build from a source" card.
type StartProps = { onRules?: () => void; onSubmission?: () => void; onImport?: () => void; onBuild?: () => void };

const BUILD_AFTER = "Change a scheme";

export function StartingPoints({ onRules, onSubmission, onImport, onBuild }: StartProps) {
  const buildCard = onBuild && (
    <button type="button" className="card starting-point" onClick={onBuild}>
      <JobIcon name={BUILD_POINT.icon} size={20} className="starting-point__icon" />
      <span className="starting-point__title">{BUILD_POINT.title}</span>
      <span className="starting-point__example">{BUILD_POINT.example}</span>
      <span className="starting-point__reads">{BUILD_POINT.reads}</span>
    </button>
  );
  return (
    <div className="starting-points">
      {STARTING_POINTS.map((point) => {
        const onPick = point.title === RULES_TITLE ? onRules : point.title === SUBMISSION_TITLE ? onSubmission : undefined;
        const active = onPick !== undefined;
        return (
          <Fragment key={point.title}>
            <button type="button" className="card starting-point" disabled={!active} onClick={onPick}>
              <JobIcon name={point.icon} size={20} className="starting-point__icon" />
              <span className="starting-point__title">{point.title}</span>
              <span className="starting-point__example">{point.example}</span>
              <span className="starting-point__reads">{point.reads}</span>
              {!active && <span className="starting-point__later">Comes in a later slice</span>}
            </button>
            {point.title === BUILD_AFTER && buildCard}
          </Fragment>
        );
      })}
      {onImport && (
        <button type="button" className="card starting-point" onClick={onImport}>
          <JobIcon name={IMPORT_POINT.icon} size={20} className="starting-point__icon" />
          <span className="starting-point__title">{IMPORT_POINT.title}</span>
          <span className="starting-point__example">{IMPORT_POINT.example}</span>
          <span className="starting-point__reads">{IMPORT_POINT.reads}</span>
        </button>
      )}
    </div>
  );
}

export function EmptyProposal({ onRules, onSubmission, onImport, onBuild }: StartProps) {
  return (
    <div className="empty-proposal">
      <div>
        <h1 className="empty-proposal__title">What must happen?</h1>
        <p className="empty-proposal__lead">
          Say it, type it or attach it. Pick a starting point, or open a scheme or case in the subject bar.
        </p>
      </div>
      <StartingPoints onRules={onRules} onSubmission={onSubmission} onImport={onImport} onBuild={onBuild} />
      <div className="loop-card">
        <h2 className="loop-card__title">Every piece of work is the same loop</h2>
        <ol className="loop-steps">
          {LOOP.map((item) => (
            <li key={item.step} className="loop-steps__item">
              <span className="loop-steps__name">{item.step}</span>
              <span className="loop-steps__text">{item.text}</span>
            </li>
          ))}
        </ol>
        <h3 className="loop-card__subtitle">One loop makes one proposal, always in these four parts</h3>
        <ol className="parts-list">
          {PARTS.map((part) => (
            <li key={part.number} className="parts-list__item">
              <span className="part-number" aria-hidden="true">
                {part.number}
              </span>
              <span className="parts-list__name">{part.name}</span>
              <span className="parts-list__text">{part.text}</span>
            </li>
          ))}
        </ol>
        <p className="loop-card__rule">Nothing is written until you press Confirm in part 3. A typed reply never confirms.</p>
      </div>
    </div>
  );
}
