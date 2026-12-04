import { useId } from "react";
import { endorsementLabel } from "../../domain/bundle/endorsement-label";
import { ENDORSEMENT_UPDATE_TEXT, type EndorsementMatch } from "../../domain/bundle/endorsement-update";
import type { ImportEdits, ImportPlan } from "../../domain/bundle/import-plan";
import type { EnvironmentName } from "../../domain/environments";

// The held endorsements that map to an endorsement of the existing target scheme, slice 10 Task 9. Spec Part A,
// "Endorsement update": the proposal shows each changed field, before from the target record and after from the bundle,
// and how many target rules name the endorsement. The default uses it as it is. The person ticks Update to change its
// title, body, and type on the target. The values are scheme configuration. They show in the browser only.

export const ENDORSEMENT_MATCHES_TEXT = {
  heading: "Endorsements on the target scheme",
  note: "Each endorsement below is on the target scheme already, with the same identifier and insurer. The import uses it as it is. Tick Update to replace its title, body, and type with the bundle. Update never changes its identifier or insurer.",
  asIs: "Used as it is.",
  update: "Updated on Confirm.",
} as const;

function shown(value: string | null): string {
  return value === null ? "empty" : JSON.stringify(value);
}

function toggle(list: readonly string[], key: string, on: boolean): string[] {
  return on ? [...list.filter((item) => item !== key), key] : list.filter((item) => item !== key);
}

function MatchRow({ match, edits, onEdit, environment }: { match: EndorsementMatch; edits: ImportEdits; onEdit: (edits: ImportEdits) => void; environment: EnvironmentName }) {
  const boxId = useId();
  const label = endorsementLabel(match.identifier, match.target.title);
  return (
    <li className="mapping-row mapping-row--matched" aria-label={`Endorsement ${label}`}>
      <span className="mapping-row__name">{`${label} (id ${match.target.id})`}</span>
      <p className="compare__note">{ENDORSEMENT_UPDATE_TEXT.rules(match.ruleCount, match.unreadRules)}</p>
      {match.changes.length === 0 ? (
        <p className="compare__note">{ENDORSEMENT_UPDATE_TEXT.noChange}</p>
      ) : (
        <>
          <ul className="compare__note" aria-label={`Changes of ${match.identifier}`}>
            {match.changes.map(({ field, before, after }) => (
              <li key={field} className="mono">{`${field}: ${shown(before)} to ${shown(after)}`}</li>
            ))}
          </ul>
          <input
            id={boxId}
            type="checkbox"
            checked={match.update}
            onChange={(event) => onEdit({ ...edits, endorsementUpdates: toggle(edits.endorsementUpdates ?? [], match.key, event.target.checked) })}
          />
          <label htmlFor={boxId}>{`Update ${match.identifier} on ${environment}`}</label>
          <p className="compare__note">{match.update ? ENDORSEMENT_MATCHES_TEXT.update : ENDORSEMENT_MATCHES_TEXT.asIs}</p>
        </>
      )}
    </li>
  );
}

export function EndorsementMatches({ plan, edits, onEdit, environment }: { plan: ImportPlan; edits: ImportEdits; onEdit: (edits: ImportEdits) => void; environment: EnvironmentName }) {
  const matches = plan.endorsementMatches ?? [];
  if (matches.length === 0) return null;
  return (
    <>
      <h3 className="export-card__label">{ENDORSEMENT_MATCHES_TEXT.heading}</h3>
      <p className="compare__note">{ENDORSEMENT_MATCHES_TEXT.note}</p>
      <ul className="mapping-list" aria-label={ENDORSEMENT_MATCHES_TEXT.heading}>
        {matches.map((match) => (
          <MatchRow key={match.key} match={match} edits={edits} onEdit={onEdit} environment={environment} />
        ))}
      </ul>
    </>
  );
}
