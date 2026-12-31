import { useId } from "react";
import { coversOf, otherCovers, type CoverSetting, type SettingEffect } from "../../domain/build/ratings/review";
import type { RatingEdits } from "../../jobs/build/useRatingEdits";
import { More } from "./RatingMore";
import { effectText, RATING_TEXT, signedPounds } from "./rating-editor-words";

// The choices that the specification leaves open, each with its default (questions 7 to 9 of the spec).

type ChoiceProps = { legend: string; note?: string; options: readonly { label: string; isOn: boolean; onPick: () => void }[]; effect: SettingEffect };

function Choice({ legend, note, options, effect }: ChoiceProps) {
  const name = useId();
  const other = effectText(effect);
  return (
    <fieldset className="rating-switch">
      <legend className="export-card__label">{legend}</legend>
      {options.map(({ label, isOn, onPick }) => (
        <label key={label} className="rating-switch__option">
          <input type="radio" name={name} checked={isOn} onChange={onPick} /> {label}
        </label>
      ))}
      {note !== undefined && <span className="compare__note">{note}</span>}
      {other !== undefined && <span className="compare__note">{other}</span>}
    </fieldset>
  );
}

function CoverChoice({ job, setting, legend }: { job: RatingEdits; setting: CoverSetting; legend: string }) {
  const { covers } = job.review.spec;
  const names = covers.map(({ name }) => name);
  const now = coversOf(job.settings[setting], covers);
  return (
    <fieldset className="rating-switch">
      <legend className="export-card__label">{legend}</legend>
      {names.map((name) => {
        const effect = job.effects[setting][name];
        return (
          <label key={name} className="rating-switch__option">
            <input type="checkbox" checked={now.includes(name)} aria-label={name} onChange={() => job.setSettings({ [setting]: otherCovers(job.settings[setting], name, covers) })} /> {name}
            {effect && <span className="compare__note">{Number(effect.change) === 0 ? RATING_TEXT.noExample : `The other choice: ${signedPounds(effect.change)}`}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}

export function RatingSwitches({ job }: { job: RatingEdits }) {
  const { settings, effects, setSettings, review } = job;
  const loadings = review.spec.items.filter(({ basis, covers }) => basis === "loading" && covers === undefined);
  return (
    <section className="export-card" aria-label={RATING_TEXT.switches}>
      <h3 className="export-card__title">{RATING_TEXT.switches}</h3>
      <div className="rating-switches">
        <Choice
          legend="IPT"
          effect={effects.iptOnFee}
          options={[
            { label: "On the premium only (default)", isOn: !settings.iptOnFee, onPick: () => setSettings({ iptOnFee: false }) },
            { label: "On the premium and the policy fee", isOn: settings.iptOnFee, onPick: () => setSettings({ iptOnFee: true }) },
          ]}
        />
        <Choice
          legend="Two loadings on one case"
          effect={effects.loadings}
          note={settings.loadings === "multiply" ? RATING_TEXT.multiply : RATING_TEXT.add}
          options={[
            { label: "Multiply (default)", isOn: settings.loadings === "multiply", onPick: () => setSettings({ loadings: "multiply" }) },
            { label: "Add", isOn: settings.loadings === "add", onPick: () => setSettings({ loadings: "add" }) },
          ]}
        />
        {settings.loadings === "multiply" && review.spec.items.some(({ adds }) => adds !== undefined) && (
          <Choice
            legend="The loadings of a section that the specification adds"
            effect={effects.addAsText}
            options={[
              { label: "Add them, and multiply the other ones (default)", isOn: settings.addAsText, onPick: () => setSettings({ addAsText: true }) },
              { label: "Multiply all", isOn: !settings.addAsText, onPick: () => setSettings({ addAsText: false }) },
            ]}
          />
        )}
        {review.spec.items.some(({ share }) => share !== undefined && share.on === undefined) && (
          <Choice
            legend="A percentage of the premium of other covers"
            effect={effects.shareOn}
            note={RATING_TEXT.shareOn}
            options={[
              { label: "On the premium with its loadings (default)", isOn: settings.shareOn === "loaded", onPick: () => setSettings({ shareOn: "loaded" }) },
              { label: "On the premium without its loadings", isOn: settings.shareOn === "base", onPick: () => setSettings({ shareOn: "base" }) },
            ]}
          />
        )}
        {review.spec.items.some(({ basis, appliesTo }) => basis === "loading" && appliesTo === "renewal") && (
          <div className="rating-switch">
            <span className="export-card__label">Renewal uplift</span>
            <span>{RATING_TEXT.uplift}</span>
            <More label={RATING_TEXT.aboutUplift}>{RATING_TEXT.upliftNote}</More>
          </div>
        )}
        {loadings.some(({ theftExposedOnly }) => !theftExposedOnly) && <CoverChoice job={job} setting="loadingCovers" legend="Covers of a loading" />}
        {loadings.some(({ theftExposedOnly }) => theftExposedOnly) && <CoverChoice job={job} setting="theftExposedCovers" legend="Covers of an alarm discount" />}
      </div>
    </section>
  );
}
