import { useId, useMemo, useState } from "react";
import { and, type ImportEdits, type ImportStep, type PlanScheme } from "../../domain/bundle/import-plan";
import { ruleLines, type RuleLinesInput } from "../../domain/bundle/rule-lines";
import { stepChosen, withStep } from "../../jobs/import/edits";
import { needText } from "../../jobs/import/words";
import { Chevron } from "../icons";
import { plainText } from "../plain-text";
import { plural } from "../text";
import { fieldName } from "./field-name";
import { SearchList } from "./SearchList";

// The steps of the import proposal, artboards E12 and E13 (slice 19 Task 9, I8). Each step is one line with its number, an
// arrow that opens it, and a switch. The line names what the person must know: a mapping that is missing, a note, and why
// the step is left out.

function dependsText(step: ImportStep): string | undefined {
  if (step.dependsOn.length === 0) return undefined;
  return `depends on ${step.dependsOn.length === 1 ? "step" : "steps"} ${and(step.dependsOn.map(String))}`;
}

function stepDetail(step: ImportStep): string | undefined {
  const parts: string[] = [];
  if (step.kind === "scheme" && step.after) parts.push(String(step.after.name));
  if (step.reused) parts.push(`${plural(step.reused, "more lookup is", "more lookups are")} used again`);
  if (step.kind === "publish" && step.included) parts.push("a step you can leave out");
  const depends = dependsText(step);
  if (depends) parts.push(depends);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

// The endorsements of an endorsement step, each as "<identifier>: <title>" from the record (slice 10 Task 2).
function EndorsementNames({ step }: { step: ImportStep }) {
  const names = step.after && Array.isArray(step.after.endorsements) ? step.after.endorsements.map(String) : [];
  if (names.length === 0) return null;
  const items = names.map((text, index) => ({ key: String(index), text, node: (isHidden: boolean) => <li key={index} hidden={isHidden}>{text}</li> }));
  return <SearchList label={`Endorsements of step ${step.n}`} name={fieldName("import-step-endorsements", step.key)} className="map-row__units" items={items} />;
}

// Each rule that a rules step creates, in words, so that the person sees it before Confirm (slice 18 Task 9). A step can hold 500 rules, so
// the step makes the words only when the person opens it.
type RuleSource = Pick<RuleLinesInput, "plan" | "records" | "mappings" | "targetSet">;

function RuleWords({ step, source: { plan, records, mappings, targetSet } }: { step: ImportStep; source: RuleSource }) {
  const items = useMemo(
    () => ruleLines({ plan, step: step.n, records, toPlain: plainText, mappings, targetSet }).map(({ key, text }) => ({ key, text, node: (isHidden: boolean) => <li key={key} hidden={isHidden}>{text}</li> })),
    [plan, step.n, records, mappings, targetSet],
  );
  return <SearchList label={`Rules of step ${step.n}`} name={fieldName("import-step-rules", step.key)} className="map-row__units" items={items} />;
}

// Each field and setting that the scheme create sends, with its value, so that the person sees it before Confirm
// (Task 10a, review R3). The values are scheme configuration from the bundle. They show in the browser only.
function SchemeValues({ scheme }: { scheme: PlanScheme }) {
  if (scheme.fields.length === 0 && scheme.settings.length === 0) return null;
  return (
    <>
      <p className="map-row__text">The fields and settings that the create sends:</p>
      <ul className="map-row__units mono" aria-label="Fields and settings of the new scheme">
        {scheme.fields.map(({ name, value }) => (
          <li key={`field:${name}`}>{`${name}: ${JSON.stringify(value)}`}</li>
        ))}
        {scheme.settings.map(({ key, value }) => (
          <li key={`setting:${key}`}>{`Setting ${key}: ${JSON.stringify(value)}`}</li>
        ))}
      </ul>
    </>
  );
}

type StepProps = { step: ImportStep; edits: ImportEdits; onEdit: (edits: ImportEdits) => void; scheme?: PlanScheme; rules?: RuleSource };

function StepRow({ step, edits, onEdit, scheme, rules }: StepProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // The words stay after the first opening, so that a closed step keeps its search.
  const [wasOpen, setWasOpen] = useState(false);
  const detail = stepDetail(step);
  const notes = step.notes ?? [];
  const hasProblem = step.open.length > 0;
  const values = scheme ? scheme.fields.length + scheme.settings.length : 0;
  return (
    <li className={`map-row step-line${hasProblem ? " map-row--unresolved" : ""}${step.included ? "" : " step-line--out"}`} aria-label={`Step ${step.n}`}>
      <div className="map-row__head">
        <span className="step-line__number mono">{step.n}</span>
        <button
          type="button"
          className="export-link"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`${open ? "Hide" : "Show"} the details of step ${step.n}`}
          onClick={() => {
            setOpen(!open);
            setWasOpen(true);
          }}
        >
          <Chevron open={open} size={13} />
        </button>
        <span className="step-line__main">
          <span className="map-row__name">{step.title}</span>
          {detail && <span className="map-row__note">{detail}</span>}
          {values > 0 && <span className="map-row__note">{`sends ${plural(values, "value", "values")}`}</span>}
          {hasProblem && <span className="map-row__note map-row__note--danger">{`needs ${plural(step.open.length, "mapping", "mappings")}`}</span>}
          {notes.length > 0 && <span className="map-row__note map-row__note--warning">{plural(notes.length, "note", "notes")}</span>}
        </span>
        <span className="map-row__end">
          {!step.included && <span className="mapping-pill mapping-pill--choice">Left out</span>}
          <input
            name={fieldName("import-step", step.key)}
            type="checkbox"
            className="switch"
            aria-label={step.kind === "publish" ? `Publish the saved question set (step ${step.n}). ${step.required ? "Required" : "Off by default"}.` : `Include step ${step.n}`}
            checked={stepChosen(edits, step)}
            disabled={step.required !== undefined}
            onChange={(event) => onEdit(withStep(edits, step, event.target.checked))}
          />
        </span>
      </div>
      {step.leftOut && <p className="map-row__text step-line__text">{`Left out. ${step.leftOut.reason}`}</p>}
      {step.required && <p className="map-row__text step-line__text">{step.required}</p>}
      {scheme?.shared && (
        <p className="map-row__text step-line__text">
          <strong>{scheme.shared}</strong>
        </p>
      )}
      <div id={id} className="map-row__body" hidden={!open}>
        {hasProblem && <p className="error">{`Needs a mapping: ${step.open.map(needText).join(", ")}.`}</p>}
        {notes.length > 0 && (
          <ul className="map-row__units" aria-label={`Notes of step ${step.n}`}>
            {notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        )}
        {scheme && <SchemeValues scheme={scheme} />}
        {step.kind === "endorsements" && <EndorsementNames step={step} />}
        {step.kind === "rules" && step.included && rules && wasOpen && <RuleWords step={step} source={rules} />}
        <p className="map-row__text">{`${plural(step.count, "item", "items")}${step.batch ? ` from ${step.batch}` : ""}.`}</p>
      </div>
    </li>
  );
}

export function ImportSteps({ steps, edits, onEdit, scheme, rules }: { steps: readonly ImportStep[]; edits: ImportEdits; onEdit: (edits: ImportEdits) => void; scheme: PlanScheme; rules?: RuleSource }) {
  return (
    <ol className="map-list" aria-label="Steps">
      {steps.map((step) => (
        <StepRow key={step.key} step={step} edits={edits} onEdit={onEdit} {...(step.kind === "scheme" ? { scheme } : {})} {...(rules ? { rules } : {})} />
      ))}
    </ol>
  );
}
