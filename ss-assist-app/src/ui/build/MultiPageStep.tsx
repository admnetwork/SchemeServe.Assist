import { useId, useState } from "react";
import type { BuiltPart, KeyQuestion, Setting } from "../../domain/build/acturis-build";
import type { BuildChoices, ChoiceProblem, ColumnRef } from "../../domain/build/choices";
import type { QuestionUnit } from "../../domain/build/units";
import { plural } from "../text";
import { setMultiPage, setRepeat } from "../../jobs/build/choice-edits";
import { CommitInput, Disclosure, Problems } from "./choice-parts";
import type { Change } from "./ChoicesView";

// The guided step for the MultiPages of an Acturis build (slice 11 Task 25; Nic, 2026-12-23). It explains the key question,
// the link text, and the system id one time, above a compact list with one row for each MultiPage. A row shows the three
// values and marks each one that Assist suggested. The person opens a row to change a value. One button accepts all the
// suggestions. The step blocks nothing, so the person can also go on without it.

export const MULTI_PAGE_TEXT = {
  title: "MultiPages",
  lead: (count: number) =>
    `The workbook has ${plural(count, "part", "parts")} that can occur more than one time. Each one becomes a MultiPage. The workbook gives no key question, link text, or system id, so Assist suggested them.`,
  key: "Key question",
  keyText: "The question that identifies a row, such as the address of the premises.",
  keyRenewal: "SchemeServe warns about a later change of the key question. Endorsements that a person added manually are then not carried over at renewal.",
  keyDelete: "When a person deletes a row, SchemeServe also deletes the endorsements that belong to the key answer of that row.",
  link: "Link text",
  linkText: "The text of the link that adds a row on the quote.",
  id: "System id",
  idText: "The name that identifies the MultiPage in SchemeServe, such as in a rule. No other question can have the same name.",
  suggested: "Suggested",
  accepted: "Suggested, accepted",
  person: "Your choice",
  accept: "Accept all the suggestions",
  acceptedNote: (count: number) => `You accepted ${plural(count, "suggestion", "suggestions")}. You can still change each one.`,
  useSuggestion: "Use the suggestion",
  notBuilt: "The scheme does not have this MultiPage, because the build has none of its questions.",
  rows: "Row limit",
  instances: (name: string) => `Number of ${name}`,
  limit: (limit: number) => `The workbook permits 1 to ${limit}.`,
  ambiguous: "Another repeated part starts at the same row of the workbook. So Assist cannot tell the two apart, and the limit of the workbook applies.",
} as const;

type Field = "keyQuestion" | "linkText" | "systemId";

const PROBLEM_FIELDS: Readonly<Partial<Record<ChoiceProblem["kind"], Field>>> = {
  "key-not-found": "keyQuestion",
  "key-not-allowed": "keyQuestion",
  "link-text-not-allowed": "linkText",
  "system-id-not-allowed": "systemId",
};

export type MultiPageStepProps = { parts: readonly BuiltPart[]; units: readonly QuestionUnit[]; problems: readonly ChoiceProblem[]; choices: BuildChoices; onChange: Change };

// One suggestion that the person accepted. When the suggestion changes later, the person did not accept the new one.
function suggestionKey(part: BuiltPart, field: Field): string | undefined {
  const setting: Setting<unknown> | null = part[field];
  return setting === null || setting.from === "person" ? undefined : JSON.stringify([part.firstUnitId, field, setting.value]);
}

export function MultiPageStep({ parts, units, problems, choices, onChange }: MultiPageStepProps) {
  const id = useId();
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  if (parts.length === 0) return null;
  const open = parts.filter((part) => part.built).flatMap((part) => (["keyQuestion", "linkText", "systemId"] as const).flatMap((field) => suggestionKey(part, field) ?? []));
  const acceptedNow = open.filter((key) => accepted.has(key)).length;
  const questions = new Map(units.map((unit) => [unit.id, unit.question]));
  return (
    <section className="export-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="export-card__title">
        {MULTI_PAGE_TEXT.title}
      </h2>
      <p className="compare__note">{MULTI_PAGE_TEXT.lead(parts.length)}</p>
      <dl className="build-terms">
        <dt>{MULTI_PAGE_TEXT.key}</dt>
        <dd id={`${id}-keyQuestion`}>
          {MULTI_PAGE_TEXT.keyText} {MULTI_PAGE_TEXT.keyRenewal} {MULTI_PAGE_TEXT.keyDelete}
        </dd>
        <dt>{MULTI_PAGE_TEXT.link}</dt>
        <dd id={`${id}-linkText`}>{MULTI_PAGE_TEXT.linkText}</dd>
        <dt>{MULTI_PAGE_TEXT.id}</dt>
        <dd id={`${id}-systemId`}>{MULTI_PAGE_TEXT.idText}</dd>
      </dl>
      <div className="export-row">
        <button type="button" className="small-button" disabled={open.length === 0} onClick={() => setAccepted(new Set(open))}>
          {MULTI_PAGE_TEXT.accept}
        </button>
        <span role="status" className="mapping-row__source">
          {acceptedNow > 0 ? MULTI_PAGE_TEXT.acceptedNote(acceptedNow) : ""}
        </span>
      </div>
      <ul className="mapping-list" aria-label={MULTI_PAGE_TEXT.title}>
        {parts.map((part) => (
          <PartRow
            key={part.firstUnitId}
            part={part}
            questions={questions}
            problems={problems.filter((problem) => problem.partId !== undefined && [part, ...part.nested].some((item) => item.firstUnitId === problem.partId))}
            choices={choices}
            onChange={onChange}
            isAccepted={(field) => accepted.has(suggestionKey(part, field) ?? "")}
            explain={id}
          />
        ))}
      </ul>
    </section>
  );
}

type PartRowProps = {
  part: BuiltPart;
  questions: ReadonlyMap<string, string>;
  problems: readonly ChoiceProblem[];
  choices: BuildChoices;
  onChange: Change;
  isAccepted: (field: Field) => boolean;
  // The start of the ids of the three explanations.
  explain: string;
};

function PartRow({ part, questions, problems, choices, onChange, isAccepted, explain }: PartRowProps) {
  const own = Object.hasOwn(choices.multiPages ?? {}, part.firstUnitId) ? (choices.multiPages?.[part.firstUnitId] ?? {}) : {};
  const numbers = [part, ...part.nested].some((item) => Object.hasOwn(choices.repeats ?? {}, item.firstUnitId));
  const changed = Object.keys(own).length > 0 || numbers;
  const mark = (field: Field) => {
    if (part[field]?.from === "person") return MULTI_PAGE_TEXT.person;
    return isAccepted(field) ? MULTI_PAGE_TEXT.accepted : MULTI_PAGE_TEXT.suggested;
  };
  // The text of a CheckBox is only its answer, so its question comes first.
  const keyName = ({ unitId, answer, text, formName }: KeyQuestion) => `${answer === undefined ? text : `${questions.get(unitId) ?? ""}: ${text}`} (${formName})`;
  const values: [Field, string, string][] = [
    ["keyQuestion", MULTI_PAGE_TEXT.key, part.keyQuestion === null ? "" : keyName(part.keyQuestion.value)],
    ["linkText", MULTI_PAGE_TEXT.link, part.linkText.value],
    ["systemId", MULTI_PAGE_TEXT.id, part.systemId.value],
  ];
  return (
    <li className={`mapping-row ${problems.length > 0 ? "mapping-row--unresolved" : changed ? "mapping-row--choice" : "mapping-row--matched"}`} aria-label={part.title}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{part.title}</span>
        <span className="mapping-row__source">{`${plural(part.columns, "column", "columns")}, up to ${plural(part.rowLimit, "row", "rows")}`}</span>
      </div>
      {part.built ? (
        <dl className="import-facts">
          {values.map(([field, label, value]) => (
            <div key={field} className="import-facts__row">
              <dt>{label}</dt>
              <dd>{value}</dd>
              <dd className={`build-mark${part[field]?.from === "person" ? " build-mark--person" : ""}`}>{mark(field)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="compare__note">{MULTI_PAGE_TEXT.notBuilt}</p>
      )}
      <Problems messages={problems.map((problem) => problem.message)} />
      <Disclosure label="the settings" of={part.title}>
        {() => (
          <div className="build-fields">
            {part.keyQuestion !== null && (
              <SettingField label={MULTI_PAGE_TEXT.key} of={part.title} describedBy={`${explain}-keyQuestion`} changed={own.keyQuestion !== undefined} onReset={() => onChange((old) => setMultiPage(old, part.firstUnitId, "keyQuestion", undefined))}>
                {(props) => (
                  <select
                    {...props}
                    className="mapping-row__picker"
                    aria-invalid={hasProblem(problems, "keyQuestion")}
                    value={part.keyQuestion?.from === "person" ? refKey(part.keyQuestion.value) : ""}
                    onChange={({ target: { value } }) => {
                      const option = part.keyOptions.find((item) => refKey(item) === value);
                      onChange((old) => setMultiPage(old, part.firstUnitId, "keyQuestion", option === undefined ? undefined : refOf(option)));
                    }}
                  >
                    <option value="">{`${MULTI_PAGE_TEXT.suggested}: ${part.keyQuestion === null ? "" : keyName(part.keyQuestion.suggestion)}`}</option>
                    {part.keyOptions.filter((item) => part.keyQuestion?.from === "person" || refKey(item) !== refKey(part.keyQuestion?.suggestion)).map((item) => (
                      <option key={refKey(item)} value={refKey(item)}>
                        {keyName(item)}
                      </option>
                    ))}
                  </select>
                )}
              </SettingField>
            )}
            {([["linkText", MULTI_PAGE_TEXT.link], ["systemId", MULTI_PAGE_TEXT.id]] as const).map(([field, label]) => (
              <SettingField key={field} label={label} of={part.title} describedBy={`${explain}-${field}`} changed={own[field] !== undefined} onReset={() => onChange((old) => setMultiPage(old, part.firstUnitId, field, undefined))}>
                {(props) => (
                  <CommitInput
                    {...props}
                    className={`input build-input${field === "systemId" ? " mono" : ""}`}
                    autoComplete="off"
                    spellCheck={field === "linkText"}
                    aria-invalid={hasProblem(problems, field)}
                    value={own[field] ?? part[field].value}
                    onCommit={(value) => onChange((old) => setMultiPage(old, part.firstUnitId, field, value.trim() === part[field].suggestion ? undefined : value.trim()))}
                  />
                )}
              </SettingField>
            ))}
            <NumberField label={MULTI_PAGE_TEXT.rows} part={part} of={part.title} value={part.rowLimit} problems={problems} choices={choices} onChange={onChange} />
            {part.nested.map((item) => (
              <NumberField key={item.path.join("/") + item.firstUnitId} label={MULTI_PAGE_TEXT.instances(item.path[item.path.length - 1] ?? "")} part={item} of={part.title} value={item.instances} problems={problems} choices={choices} onChange={onChange} />
            ))}
          </div>
        )}
      </Disclosure>
    </li>
  );
}

function hasProblem(problems: readonly ChoiceProblem[], field: Field): boolean | undefined {
  return problems.some((problem) => PROBLEM_FIELDS[problem.kind] === field) || undefined;
}

function refOf({ unitId, answer, instance }: ColumnRef): ColumnRef {
  return { unitId, ...(answer === undefined ? {} : { answer }), ...(instance === undefined ? {} : { instance }) };
}

function refKey(ref: ColumnRef | undefined): string {
  return ref === undefined ? "" : JSON.stringify([ref.unitId, ref.answer ?? null, ref.instance ?? null]);
}

type ControlProps = { id: string; "aria-label": string; "aria-describedby": string };

function SettingField({ label, of, describedBy, changed, onReset, children }: { label: string; of: string; describedBy: string; changed: boolean; onReset: () => void; children: (props: ControlProps) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="build-field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children({ id, "aria-label": `${label} of ${of}`, "aria-describedby": describedBy })}
      {changed && (
        <button type="button" className="small-button" aria-label={`${MULTI_PAGE_TEXT.useSuggestion}: ${label} of ${of}`} onClick={() => {
            onReset();
            // The button goes, so the focus goes to the control of the setting.
            document.getElementById(id)?.focus();
          }}
        >
          {MULTI_PAGE_TEXT.useSuggestion}
        </button>
      )}
    </div>
  );
}

// The number in the text of the person. Undefined for an empty text. A text that is not a whole number stays a text.
function countOf(text: string): number | string | undefined {
  const own = text.trim();
  if (own === "") return undefined;
  return /^\d+$/.test(own) && Number.isSafeInteger(Number(own)) ? Number(own) : own;
}

// The row limit of a MultiPage, or the number of instances of a nested repeat. An empty value gives the workbook limit back.
function NumberField({ label, of, part, value, problems, choices, onChange }: { label: string; of: string; part: { firstUnitId: string; ambiguous: boolean; limit: number }; value: number; problems: readonly ChoiceProblem[]; choices: BuildChoices; onChange: Change }) {
  const id = useId();
  const { firstUnitId, ambiguous, limit } = part;
  const own = !ambiguous && Object.hasOwn(choices.repeats ?? {}, firstUnitId) ? choices.repeats?.[firstUnitId] : undefined;
  const wrong = problems.some((problem) => problem.kind === "number-not-allowed" && problem.partId === firstUnitId);
  return (
    <div className="build-field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <CommitInput
        id={id}
        className="input build-input build-input--number"
        inputMode="numeric"
        autoComplete="off"
        aria-label={`${label} of ${of}`}
        aria-describedby={`${id}-hint`}
        aria-invalid={wrong || undefined}
        disabled={ambiguous}
        value={String(own ?? value)}
        onCommit={(text) => {
          const count = countOf(text);
          onChange((old) => setRepeat(old, firstUnitId, count === limit ? undefined : count));
        }}
      />
      <span id={`${id}-hint`} className="field__hint">
        {ambiguous ? MULTI_PAGE_TEXT.ambiguous : MULTI_PAGE_TEXT.limit(limit)}
      </span>
    </div>
  );
}
