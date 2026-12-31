import { useId, useMemo, type ReactNode, type Ref } from "react";
import { HAND_OVER_TEXT, type HandOver, type HandOverBuild } from "../../domain/build/hand-over";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { referenceSettings, type OpenEffect, type SettingItem } from "../../domain/build/reference-settings";
import { SCHEME_NAME_MAX } from "../../domain/bundle/scheme-name";
import type { BuiltFileKind } from "../../domain/bundle/types";
import { useHandOver, type HandOverActions } from "../../jobs/build/useHandOver";
import { ViewButton } from "../parts/FileViewer";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";

// The last step of the build (slice 11 Task 15): the scheme name, and the two actions. "Import as a new scheme" gives the
// bundle in memory to the import panel. "Download bundle" saves the same bundle as a zip. handOver() gives the one answer
// for both. Nothing here writes to SchemeServe, to the Worker, or to browser storage.

export const STEP_TEXT = {
  title: "Import the built scheme",
  name: "Scheme name",
  suggested: "Assist suggests this name from the source file. You can change it.",
  length: (count: number) => `${count} of ${SCHEME_NAME_MAX} characters`,
  import: "Import as a new scheme",
  importNote: "The import panel opens with the bundle. There you map it, review it, and press Confirm. Assist writes nothing before that Confirm.",
  download: "Download bundle",
  viewSummary: "View summary",
  downloadNote: "The zip holds the same bundle and summary.md. You can load it in the import panel later. It holds the questions and the lookups of the build.",
  downloadParts: ({ rules, rating }: { rules: boolean; rating: boolean }) =>
    `The zip holds the same bundle and summary.md. You can load it in the import panel later. It holds ${new Intl.ListFormat("en-GB").format(["the questions", "the lookups", ...(rules ? ["the rules", "the endorsements"] : []), ...(rating ? ["the rating"] : []), "the documents"]).replace(/ and (?=[^,]*$)/, ", and ")} of the build.`,
  withoutRules: "Import with no rules",
  withoutRulesNote: "The new scheme then gets no rule, no endorsement, and no question for a warning from the specification. It gets the documents, but SchemeServe does not make them by itself. Your decisions about the rules stay.",
  withoutRatings: "Import with no ratings",
  withoutRatingsNote: "The new scheme then gets no rating, and no risk group or charge from the rates. SchemeServe gives no price before the scheme has a rating. Your changes to the rating stay.",
  off: (count: number) => `Both actions are off, because ${plural(count, "problem blocks", "problems block")} them:`,
  goTo: (title: string) => `Go to "${title}"`,
  running: "The import is off while a run is in progress.",
  notes: "What to know before the import:",
  notesLine: (count: number) => `What to know before the import: ${plural(count, "note", "notes")}`,
  working: "Assist is making the bundle.",
  changed: "The build changed while Assist made the bundle, so Assist dropped that bundle. Press the button again.",
  fault: "Assist has a fault: it could not make the bundle.",
  downloaded: (name: string) => `Assist saved ${name}.`,
  made: (name: string, id: number, environment: string) =>
    `An import from this build view already made the scheme "${name}" (id ${id}) on ${environment}. If you change nothing, the import goes on with that scheme. After a change, the import does not go on with it. With the same name, the import stops, because ${environment} already has a scheme of that name. With a new name, it makes a second scheme.`,
  keepZip: "Download the bundle before you import it. If the import stops and this page reloads, load the same zip in the import panel in this browser. The import then goes on. A new build after a reload cannot go on with that import.",
} as const;

export const FROM_TEXT = {
  title: (name: string) => `From the reference scheme "${name}"`,
  lead: (name: string) => `These values come from the reference scheme "${name}", not from the source file. The import creates the new scheme with them. The import does not share the new scheme. The new scheme does not get the description, the reference, and the live date of that scheme.`,
  insurers: (names: readonly string[]) => (names.length === 0 ? "The reference scheme gives no insurer. Add the insurers in the import proposal." : `Insurers: ${names.join(", ")}.`),
  effects: {
    email: "Settings about emails",
    payment: "Settings about payments",
    share: "Settings that publish or share the scheme, or show it to others",
    automatic: "Settings that act automatically",
    access: "Settings for who can put a case on cover, adjust it, or renew it, and when",
    price: "Settings that change a price: commission, fee, tax, and rates",
    unknown: "Settings whose effect Assist does not know",
  } satisfies Record<OpenEffect, string>,
  noEffect: "No copied setting is about emails, payments, publication, automatic actions, cover, renewals, or prices.",
  noValue: "no value",
} as const;

// SpecRules.tsx takes the type from here until its own split.
export type { HandOverActions };

type Choice = { chosen: boolean; onChange: (chosen: boolean) => void };

type Props = {
  build: HandOverBuild;
  reference: LoadedReference | undefined;
  file: string;
  fileKind?: BuiltFileKind;
  name: string;
  suggested: boolean;
  onName: (name: string) => void;
  state: HandOver;
  actions: HandOverActions;
  importButton?: Ref<HTMLButtonElement>;
  // The choice to import with no rules. Only a build with a review of the rules has it.
  withoutRules?: Choice;
  // The same for the ratings.
  withoutRatings?: Choice;
  partOf?: PartOf;
  // What the bundle does not have of the rules (LastLook.tsx).
  lastLook?: ReactNode;
};

// The part of the build that gives a reason, and the way to it.
export type PartOf = (reason: string) => { title: string; go: () => void } | undefined;

export function HandOverStep({ build, reference, file, fileKind = "acturis", name, suggested, onName, state, actions, importButton, withoutRules, withoutRatings, partOf, lastLook }: Props) {
  const id = useId();
  const { work, isWorking, made, onDownload, viewSummary, onImport } = useHandOver({ build, reference, file, fileKind, name, state, actions });
  const { canGo, reasons, notes, nameProblem, lookupWarning } = state;
  return (
    <section className="export-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="export-card__title">
        {STEP_TEXT.title}
      </h2>
      <div className="build-field">
        <label className="field__label" htmlFor={`${id}-name`}>
          {STEP_TEXT.name}
        </label>
        <input
          id={`${id}-name`}
          className="input build-input"
          autoComplete="off"
          data-problem={nameProblem === undefined ? undefined : ""}
          value={name}
          aria-invalid={nameProblem !== undefined || undefined}
          aria-describedby={`${id}-name-note`}
          onChange={(event) => onName(event.target.value)}
        />
        <span id={`${id}-name-note`} className="compare__note">
          {nameProblem ?? STEP_TEXT.length(name.trim().length)}
        </span>
      </div>
      {suggested && <p className="compare__note">{STEP_TEXT.suggested}</p>}
      {made.map((scheme) => (
        <p key={scheme.id} className="banner banner--unknown-outcome">
          {STEP_TEXT.made(scheme.name, scheme.id, actions.environment)}
        </p>
      ))}
      {lookupWarning && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{lookupWarning.lead}</p>
          <ul className="build-limits" aria-label="Limits of the lookups">
            {lookupWarning.cases.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="build-limits__lead">{HAND_OVER_TEXT.lookupWay}</p>
        </div>
      )}
      {notes.length > 0 && (
        <details className="build-more">
          <summary>{STEP_TEXT.notesLine(notes.length)}</summary>
          <ul className="build-limits" aria-label={STEP_TEXT.notes}>
            {notes.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </details>
      )}
      {reference && <FromReference reference={reference} />}
      {lastLook}
      {withoutRules && <WithoutPart name="without-rules" choice={withoutRules} label={STEP_TEXT.withoutRules} note={STEP_TEXT.withoutRulesNote} />}
      {withoutRatings && <WithoutPart name="without-ratings" choice={withoutRatings} label={STEP_TEXT.withoutRatings} note={STEP_TEXT.withoutRatingsNote} />}
      <p className="compare__note">{STEP_TEXT.keepZip}</p>
      <div id={`${id}-reasons`}>
        <HandOverReasons reasons={reasons} partOf={partOf} />
        {actions.off && <p className="compare__note">{STEP_TEXT.running}</p>}
      </div>
      <div className="export-row">
        <button ref={importButton} type="button" className="primary-button primary-button--small" disabled={!canGo || actions.off} aria-describedby={`${id}-reasons ${id}-import`} onClick={() => void onImport()}>
          {STEP_TEXT.import}
        </button>
        <button type="button" className="small-button" disabled={!canGo} aria-describedby={`${id}-reasons ${id}-download`} onClick={() => void onDownload()}>
          {STEP_TEXT.download}
        </button>
        <ViewButton label={STEP_TEXT.viewSummary} file={viewSummary} disabled={!canGo} describedBy={`${id}-reasons`} />
        <span role="status" className="mapping-row__source">
          {isWorking ? STEP_TEXT.working : work.status === "saved" ? STEP_TEXT.downloaded(work.name) : work.status === "changed" ? STEP_TEXT.changed : ""}
        </span>
      </div>
      {work.status === "fault" && (
        <p className="error" role="alert">
          {STEP_TEXT.fault}
        </p>
      )}
      <p id={`${id}-import`} className="compare__note">
        {STEP_TEXT.importNote}
      </p>
      <p id={`${id}-download`} className="compare__note">
        {build.added === undefined ? STEP_TEXT.downloadNote : STEP_TEXT.downloadParts({ rules: !build.added.withoutRules, rating: build.added.parts.ratings.length > 0 })}
      </p>
    </section>
  );
}

// A choice to import with no part of a kind.
function WithoutPart({ name, choice, label, note }: { name: string; choice: Choice; label: string; note: string }) {
  const id = useId();
  return (
    <div className="build-field">
      <label>
        <input type="checkbox" name={name} checked={choice.chosen} aria-describedby={id} onChange={(event) => choice.onChange(event.target.checked)} /> {label}
      </label>
      <span id={id} className="compare__note">
        {note}
      </span>
    </div>
  );
}

// What the new scheme gets from the scheme record of the reference. The settings with an effect are always in view.
function FromReference({ reference }: { reference: LoadedReference }) {
  const id = useId();
  const { schemeName } = reference.source;
  const { open, other } = useMemo(() => referenceSettings(reference.scheme), [reference]);
  return (
    <section className="build-from" aria-labelledby={id}>
      <h3 id={id} className="export-card__label">
        {FROM_TEXT.title(schemeName)}
      </h3>
      <p className="compare__note">{FROM_TEXT.lead(schemeName)}</p>
      <p>{FROM_TEXT.insurers(reference.scheme.insurers.map(({ name, sourceId }) => name || String(sourceId)))}</p>
      {open.length === 0 && <p className="compare__note">{FROM_TEXT.noEffect}</p>}
      {open.map(({ effect, items }) => (
        <div key={effect}>
          <p className="build-limits__lead">{FROM_TEXT.effects[effect]}</p>
          <SettingList label={FROM_TEXT.effects[effect]} items={items} />
        </div>
      ))}
      {other.length > 0 && <Disclosure label={`the ${plural(other.length, "other setting", "other settings")}`}>{() => <SettingList label="Other settings" items={other} />}</Disclosure>}
    </section>
  );
}

function SettingList({ label, items }: { label: string; items: readonly SettingItem[] }) {
  return (
    <ul className="build-limits" aria-label={label}>
      {items.map(({ name, value }) => (
        <li key={name}>{`${name}: ${value === "" ? FROM_TEXT.noValue : value}`}</li>
      ))}
    </ul>
  );
}

export function HandOverReasons({ reasons, partOf }: { reasons: readonly string[]; partOf?: PartOf }) {
  if (reasons.length === 0) return null;
  return (
    <div className="error" tabIndex={-1} data-problem="">
      <p className="build-limits__lead">{STEP_TEXT.off(reasons.length)}</p>
      <ul className="build-limits" aria-label="Reasons that block the import">
        {reasons.map((text) => {
          const part = partOf?.(text);
          return (
            <li key={text}>
              <span>{text}</span>
              {part && (
                <>
                  {" "}
                  <button type="button" className="small-button" onClick={part.go}>
                    {STEP_TEXT.goTo(part.title)}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
