import { memo, useEffect, useId, useMemo, useRef, useState, type DragEvent } from "react";
import type { FetchLike } from "../../client/auth";
import { handOver, suggestedSchemeName, suggestedSpecName } from "../../domain/build/hand-over";
import { readReferenceBundle } from "../../domain/build/reference-bundle";
import { rowAccount, type ActurisSource, type FailedUnit, type QuestionUnit, type SheetAccount } from "../../domain/build/units";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { BuildOutcome, BuildStatus, FailedRows } from "./BuildOutcome";
import { BuiltSetView, FixedPagesView } from "./BuiltSetView";
import { countChoices } from "./choice-edits";
import { ChoicesView } from "./ChoicesView";
import { HandOverStep, type HandOverActions } from "./HandOverStep";
import { MultiPageStep } from "./MultiPageStep";
import { partTree, readSourceBytes, repeatText, typeCounts, type PartNode, type SourceRead } from "./read-view";
import { ReferenceStep, type ReferenceState } from "./ReferenceStep";
import { CONVERT_REFUSAL } from "../ingest/SubmissionDrop";
import { SPEC_BUILD_TEXT, SpecBuild, specStages } from "./SpecBuild";
import { readSpecification, specKind, type SpecReadRefusal } from "./spec-read";
import { useActurisBuild } from "./useActurisBuild";
import { useSpecBuild, type SpecSource } from "./useSpecBuild";

// The read view of "Build from a source" (slice 11 Task 7). The person drops an Acturis workbook. The browser reads it
// with the Task 6 read and shows the product, the parts as a tree with their repeat limits, the questions and the
// answer types of each part, the row account, and each failed row with its reason.
// - The read makes no request. The Worker never receives the workbook.
// - The read result stays in the React state of this panel only. It goes when the panel closes. Nothing is stored. The
//   panel stays, hidden, while the import panel shows its bundle (LoopWorkspace).
// - A question shows its answer count, never its answers, so a long list stays one line.
// - Below the read, the person changes the choices of the build (Task 25), and sees the result of each change at once.
// - The last steps show the built set, take the scheme name, and give the bundle to the import panel or to a file (Task 15).
// - A written specification takes the other path (Task 22). useSpecBuild.ts and SpecBuild.tsx hold it. The two paths share
//   the drop zone, the reference scheme, the scheme name, and the hand-over.
// - No write. Only the Confirm of the import panel writes.
// LoopWorkspace offers the panel with the rule of the import panel: no scheme open, dev, labs, and beta only.

export const BUILD_TEXT = {
  title: "Build from a source: no proposal open",
  dropTitle: "Drop an Acturis workbook or a written specification here",
  dropLead:
    "Assist reads a workbook in this browser and sends nothing. For a specification, the model gets the section titles and then the text of each section, only after you start each step. A DOCX goes to the Assist Worker, which gives its text. Nothing is stored, and nothing is written to SchemeServe.",
  choose: "Choose a workbook",
  chooseSpec: "Choose a specification",
  kinds: "An Acturis data-capture workbook (.xlsx), or a written specification (.txt, .md, .docx, or .pdf).",
  reading: "Reading the workbook",
  readingSpec: "Reading the specification",
  readTitle: "What the workbook holds",
  product: "Product",
  rows: "Rows",
  complete: "Every row of both sheets is in a unit, a failed row, or the blank rows.",
  notComplete: "The row counts do not agree with the rows of the sheets. Assist found these problems:",
  parts: "Parts",
  failed: "Rows that Assist cannot read",
  noFailed: "None. Assist read every row.",
  notOnCover: "Not on the cover",
  noType: "No type",
  back: "Back to the build",
  backNote: "The build and your choices stay in this page while the import shows.",
  stopped: "Assist has a fault: the last change stopped the build. The view shows the build before that change.",
  stoppedDefaults: "Assist has a fault: the build of this workbook stopped.",
  undo: "Set the last change back",
  firstOnly: "Assist read only the first file.",
  unreadable: "The browser could not read the file.",
  notRead: "Assist reads the source file only. It reads no environment.",
} as const;

const SPEC_REFUSAL: Readonly<Record<SpecReadRefusal, string>> = {
  ...CONVERT_REFUSAL,
  "not-convertible": "Assist could not get text from the file. A file of scanned pages has no text.",
  "too-long": `The specification has more than ${SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB")} characters. Split it into smaller files.`,
  failed: "The file conversion failed. Try again, or save the specification as a .txt file.",
  empty: "The file has no text.",
};

type ReadState =
  | { status: "empty" }
  | { status: "reading"; spec: boolean }
  | { status: "spec"; source: SpecSource; firstOnly: boolean }
  | { status: "refused"; reason: string }
  | { status: "read"; read: SourceRead; firstOnly: boolean; file: string };

export type BuildHandOver = HandOverActions;

// send makes the calls to the Worker for a specification. shown is false while the import panel takes the place of this panel.
type Props = { handOver: BuildHandOver; send: FetchLike; onSessionEnded: () => void; shown?: boolean };

export function BuildPanel({ handOver: actions, send, onSessionEnded, shown = true }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const specInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [state, setState] = useState<ReadState>({ status: "empty" });
  // A newer drop replaces the read of an older one that is still in progress.
  const token = useRef(0);

  const [reference, setReference] = useState<ReferenceState>({ status: "none" });
  const referenceToken = useRef(0);
  // The name that the person gave. Undefined shows the suggestion.
  const [name, setName] = useState<string>();
  const importButton = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel. When the person
  // comes back from the import panel, it goes to the button that opened it.
  useEffect(() => {
    if (!shown) return;
    if (opened.current) importButton.current?.focus();
    else heading.current?.focus();
    opened.current = true;
  }, [shown]);

  async function take(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    // A drop of more than one file reads the first file only, and says so.
    const firstOnly = (files?.length ?? 0) > 1;
    const mine = ++token.current;
    const isSpec = specKind(file.name) !== null;
    setState({ status: "reading", spec: isSpec });
    setName(undefined);
    if (isSpec) {
      const result = await readSpecification(send, file).catch(() => ({ ok: false as const, reason: "failed" as const }));
      if (mine !== token.current) return;
      setState(result.ok ? { status: "spec", source: { file: file.name, read: result }, firstOnly } : { status: "refused", reason: SPEC_REFUSAL[result.reason] });
      if (!result.ok && result.reason === "session-ended") onSessionEnded();
      return;
    }
    let read: SourceRead;
    try {
      read = readSourceBytes(await bytesOf(file));
    } catch {
      read = { ok: false, reason: BUILD_TEXT.unreadable };
    }
    if (mine === token.current) setState({ status: "read", read, firstOnly, file: file.name });
  }

  async function takeReference(files: File[]) {
    const mine = ++referenceToken.current;
    setReference({ status: "reading" });
    const result = await readReferenceBundle(files);
    if (mine === referenceToken.current) setReference(result.ok ? { status: "loaded", reference: result.reference } : { status: "failed", read: result });
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer?.files ?? null);
  }

  const read = state.status === "read" ? state.read : undefined;
  const refused = state.status === "refused" ? state.reason : read && !read.ok ? read.reason : undefined;
  const source = read?.ok ? read.source : undefined;
  const specSource = state.status === "spec" ? state.source : undefined;
  const loaded = reference.status === "loaded" ? reference.reference : undefined;
  // The build has no reference scheme while Assist reads one, so handOver blocks both actions until the read ends.
  const readingReference = reference.status === "reading";
  const { choices, change, undo, defaults, result, stopped } = useActurisBuild(source, loaded);
  const spec = useSpecBuild({ send, onSessionEnded, source: specSource, reference: loaded });
  const schemeName = name ?? (source !== undefined ? suggestedSchemeName(source) : specSource !== undefined ? suggestedSpecName({ file: specSource.file, kind: specSource.read.kind, text: specSource.read.text }) : "");
  const handOverState = useMemo(() => (result === undefined ? undefined : handOver({ result, stopped, reading: readingReference, schemeName, reference: loaded })), [result, stopped, readingReference, schemeName, loaded]);
  const status = useRef<HTMLParagraphElement>(null);
  const changed = countChoices(choices);
  const stages: Stage[] = specSource !== undefined ? specStages(specSource, spec) : [
    {
      name: "Load",
      status: state.status === "reading" ? "reading" : source ? `${plural(source.units.length, "unit", "units")} read` : "not started",
      done: source !== undefined,
      current: source === undefined,
    },
    {
      name: "Act",
      status: stopped ? "stopped" : result === undefined ? "not built" : changed === 0 ? "built with the defaults" : `built with ${plural(changed, "change", "changes")}`,
      done: result !== undefined && !stopped,
      current: source !== undefined,
    },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];
  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over", refused && "submission-drop__zone--refused"].filter(Boolean).join(" ");

  return (
    <article className="proposal compare export-panel">
      <header className="proposal__header">
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {BUILD_TEXT.title}
        </h1>
        <LoopStrip stages={stages} />
      </header>
      {state.status === "reading" && <p className="compare__note">{state.spec ? BUILD_TEXT.readingSpec : BUILD_TEXT.reading}</p>}
      {(state.status === "read" || state.status === "spec") && state.firstOnly && <p className="compare__note">{BUILD_TEXT.firstOnly}</p>}
      {source && <ActurisReadView source={source} />}
      {(source ?? specSource) && <ReferenceStep state={reference} lead={specSource && SPEC_BUILD_TEXT.referenceLead} onFiles={(files) => void takeReference(files)} onRemove={() => setReference({ status: "none" })} />}
      {specSource && (
        <SpecBuild
          source={specSource}
          spec={spec}
          reference={loaded}
          reading={readingReference}
          name={schemeName}
          suggested={name === undefined && schemeName !== ""}
          onName={setName}
          actions={actions}
          importButton={importButton}
        />
      )}
      {stopped && result === undefined && (
        <p className="error" role="alert">
          {BUILD_TEXT.stoppedDefaults}
        </p>
      )}
      {state.status === "read" && source && defaults && result && handOverState && (
        // The views leave the page while the next workbook loads. So a new workbook starts with closed lists and with no
        // accepted suggestion.
        <div className={`build-steps${stopped ? " build-steps--stopped" : ""}`}>
          <div className="build-status">
            <BuildStatus result={result} handOver={handOverState} focus={status} />
            {stopped && (
              <div className="banner banner--stop build-status__stopped" role="alert">
                <span>{BUILD_TEXT.stopped}</span>
                <button
                  type="button"
                  className="small-button"
                  onClick={() => {
                    undo();
                    // The button goes, so the focus goes to the status line above it.
                    status.current?.focus();
                  }}
                >
                  {BUILD_TEXT.undo}
                </button>
              </div>
            )}
          </div>
          <FailedRows source={source} defaults={defaults} choices={choices} onChange={change} />
          <ChoicesView units={source.units} build={result.build} problems={result.problems} choices={choices} onChange={change} />
          <MultiPageStep parts={result.build.parts} units={source.units} problems={result.problems} choices={choices} onChange={change} />
          <BuildOutcome result={result} handOver={handOverState} />
          <BuiltSetView build={result.build} />
          {result.build.fixedPages && <FixedPagesView build={result.build} fixedPages={result.build.fixedPages} />}
          <HandOverStep
            build={result.build}
            reference={loaded}
            file={state.file}
            name={schemeName}
            suggested={name === undefined && schemeName !== ""}
            onName={setName}
            state={handOverState}
            actions={actions}
            importButton={importButton}
          />
        </div>
      )}
      <div
        role="group"
        aria-label="Source file drop"
        className={zoneClass}
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="submission-drop__title">{BUILD_TEXT.dropTitle}</span>
        <p className="submission-drop__text">{BUILD_TEXT.dropLead}</p>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button" disabled={state.status === "reading"} onClick={() => input.current?.click()}>
            {BUILD_TEXT.choose}
          </button>
          <button type="button" className="small-button" disabled={state.status === "reading"} onClick={() => specInput.current?.click()}>
            {BUILD_TEXT.chooseSpec}
          </button>
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Source workbook
        </label>
        <input
          id={inputId}
          name="source-workbook"
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(event) => {
            void take(event.target.files);
            event.target.value = "";
          }}
        />
        <label htmlFor={`${inputId}-spec`} className="visually-hidden">
          Source specification
        </label>
        <input
          id={`${inputId}-spec`}
          name="source-specification"
          ref={specInput}
          type="file"
          accept=".txt,.md,.docx,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          hidden
          onChange={(event) => {
            void take(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="submission-drop__small">{BUILD_TEXT.kinds}</p>
        {refused && (
          <p className="error" role="alert">
            {refused}
          </p>
        )}
      </div>
    </article>
  );
}

// The source units of a workbook: the product, the row account, the failed rows, and the parts.
// The panel renders at each choice and each drag event, and a workbook can have 29,199 rows. So this view renders only for a
// new source.
export const ActurisReadView = memo(function ActurisReadView({ source }: { source: ActurisSource }) {
  const titleId = useId();
  const account = rowAccount(source);
  const tree = partTree(source.units);
  const questions = source.units.filter((unit) => unit.question !== "").length;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {BUILD_TEXT.readTitle}
      </h2>
      <h3 className="export-card__label">{BUILD_TEXT.product}</h3>
      <dl className="import-facts" role="group" aria-label={BUILD_TEXT.product}>
        {(
          [
            ["Category", source.cover.category],
            ["Policy type", source.cover.policyType],
            ["Product target", source.cover.productTarget],
          ] as const
        ).map(([term, value]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd>{value ?? BUILD_TEXT.notOnCover}</dd>
          </div>
        ))}
      </dl>
      <h3 className="export-card__label">{BUILD_TEXT.rows}</h3>
      <div className="export-table">
        <table aria-label="Rows of the workbook">
          <thead>
            <tr>
              <th scope="col">Sheet</th>
              <th scope="col" className="export-table__number">
                Rows
              </th>
              <th scope="col" className="export-table__number">
                In units
              </th>
              <th scope="col" className="export-table__number">
                Failed
              </th>
              <th scope="col" className="export-table__number">
                Blank
              </th>
            </tr>
          </thead>
          <tbody>
            <AccountRow sheet="Risk capture" account={account.questionRows} />
            <AccountRow sheet="Risk capture with answers" account={account.answerRows} />
          </tbody>
        </table>
      </div>
      <p className="compare__note">
        {`${plural(source.units.length, "unit", "units")}: ${plural(questions, "question", "questions")} in ${plural(countParts(tree), "part", "parts")}.`}
      </p>
      {account.complete ? (
        <p className="compare__note">{BUILD_TEXT.complete}</p>
      ) : (
        <div className="error" role="alert">
          <p>{BUILD_TEXT.notComplete}</p>
          <ul>
            {account.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      <h3 className="export-card__label">{BUILD_TEXT.failed}</h3>
      {source.failed.length === 0 ? (
        <p className="compare__note">{BUILD_TEXT.noFailed}</p>
      ) : (
        <ul aria-label="Failed rows">
          {source.failed.map((unit) => (
            <FailedRow key={unit.id} unit={unit} />
          ))}
        </ul>
      )}
      <h3 className="export-card__label">{BUILD_TEXT.parts}</h3>
      <ul aria-label="Parts">
        {tree.map((node, index) => (
          <PartItem key={`${index}:${node.name}`} node={node} />
        ))}
      </ul>
    </section>
  );
});

function AccountRow({ sheet, account }: { sheet: string; account: SheetAccount }) {
  return (
    <tr>
      <th scope="row">{sheet}</th>
      <td className="export-table__number mono">{count(account.total)}</td>
      <td className="export-table__number mono">{count(account.units)}</td>
      <td className="export-table__number mono">{count(account.failed)}</td>
      <td className="export-table__number mono">{count(account.blank)}</td>
    </tr>
  );
}

function FailedRow({ unit }: { unit: FailedUnit }) {
  const where = [unit.part, unit.question].filter((text) => text !== "").join(" / ");
  const rows = unit.answerRows.length > 0 ? `, ${plural(unit.answerRows.length, "answer row", "answer rows")}` : "";
  return (
    <li>
      <span className="mono">{`${unit.id}${rows}`}</span>
      {where !== "" && <span>{` ${where}`}</span>}
      <p className="compare__note">{unit.reason}</p>
    </li>
  );
}

function PartItem({ node }: { node: PartNode }) {
  const types = typeCounts(node.questions)
    .map(({ type, count: n }) => `${type ?? BUILD_TEXT.noType} ${n}`)
    .join(", ");
  const facts = [
    node.repeats.length > 0 ? `Repeats ${node.repeats.map(repeatText).join(", ")}` : undefined,
    plural(node.questions.length, "question", "questions"),
    types === "" ? undefined : types,
  ].filter((fact): fact is string => fact !== undefined);
  return (
    <li>
      <strong>{node.name}</strong>
      {facts.map((fact) => (
        <span key={fact} className="compare__note">{` · ${fact}`}</span>
      ))}
      {node.questions.length > 0 && (
        <details>
          <summary>{plural(node.questions.length, "question", "questions")}</summary>
          <table aria-label={`Questions of ${node.name}`}>
            <tbody>
              {node.questions.map((question) => (
                <QuestionRow key={question.id} question={question} />
              ))}
            </tbody>
          </table>
        </details>
      )}
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child, index) => (
            <PartItem key={`${index}:${child.name}`} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function QuestionRow({ question }: { question: QuestionUnit }) {
  return (
    <tr>
      <td>{question.question}</td>
      <td>{question.answerType ?? BUILD_TEXT.noType}</td>
      <td className="export-table__number mono">{question.answers.length === 0 ? "-" : `${count(question.answers.length)} ${question.answers.length === 1 ? "answer" : "answers"}`}</td>
    </tr>
  );
}

function countParts(nodes: readonly PartNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countParts(node.children), 0);
}

function count(value: number): string {
  return value.toLocaleString("en-GB");
}

// Blob.arrayBuffer() where the browser has it, else FileReader.
async function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}
