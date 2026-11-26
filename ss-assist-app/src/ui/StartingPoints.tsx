// The empty proposal column, from the Main artboard. Only "Update rules" is active. It opens the rules view of a scheme.
// The other cards stay inactive until a later slice.

const STARTING_POINTS = [
  {
    title: "Change a scheme",
    example: "“Add a question on the Business activities page of Tradesman Liability.”",
    reads: "Reads the scheme and its triggers",
  },
  {
    title: "Build a scheme from a specification",
    example: "“Build Commercial Combined 2027 from the attached specification.”",
    reads: "Reads the attachment, in parts",
  },
  {
    title: "Update rules",
    example: "See every rule of a scheme in run order, its warnings, and test the rules on a case.",
    reads: "Reads the rules, the insurers, the Published set, the endorsement library, and the document templates",
  },
  {
    title: "Copy a scheme between environments",
    example: "“Copy Marine Cargo Annual from live to dev.”",
    reads: "Reads the source, read only",
  },
  {
    title: "Quote a case from a submission",
    example: "“Quote this broker presentation on Tradesman Liability.”",
    reads: "Reads the attachment and the scheme",
  },
  {
    title: "Renew a policy",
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

// onRules makes the "Update rules" card active. Without it, every card is inactive.
export function StartingPoints({ onRules }: { onRules?: () => void }) {
  return (
    <div className="starting-points">
      {STARTING_POINTS.map((point) => {
        const active = point.title === RULES_TITLE && onRules !== undefined;
        return (
          <button
            key={point.title}
            type="button"
            className="card starting-point"
            disabled={!active}
            onClick={active ? onRules : undefined}
          >
            <span className="starting-point__title">{point.title}</span>
            <span className="starting-point__example">{point.example}</span>
            <span className="starting-point__reads">{point.reads}</span>
            {!active && <span className="starting-point__later">Comes in a later slice</span>}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyProposal({ onRules }: { onRules?: () => void }) {
  return (
    <div className="empty-proposal">
      <div>
        <h1 className="empty-proposal__title">What must happen?</h1>
        <p className="empty-proposal__lead">
          Say it, type it or attach it. Pick a starting point, or open a scheme or case in the subject bar.
        </p>
      </div>
      <StartingPoints onRules={onRules} />
      <div className="card loop-card">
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
