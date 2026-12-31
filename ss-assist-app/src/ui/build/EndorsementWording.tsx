import { useId, useRef, useState } from "react";
import { removeWordingQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import type { TypedWording } from "../../domain/build/rules/typed-wording";
import { LeaveBox } from "../parts/LeaveBox";
import { RULES_TEXT } from "./rules-review-text";
import type { ItemContext } from "./RulesReviewItem";
import type { Row } from "./rules-review-list";

// The form for the wording of an endorsement that the specification names and does not give (slice 18). Assist never writes a wording, so the
// field starts empty. The name in the text is only a start for the identifier and the title.
//
// The draft is in the state of the review (useRulesReview.ts), so the words of the person stay when the form goes from the page. Each rule of the
// same endorsement has the same draft.

const TEXT = RULES_TEXT.typed;
const FIELDS = ["identifier", "title", "text"] as const satisfies readonly (keyof TypedWording)[];

type Props = { row: Row; label: string; context: Pick<ItemContext, "run" | "setWording" | "setDraft" | "removeWording" | "wordingFaults"> };

export function EndorsementWording({ row, label, context }: Props) {
  const { id, typed, wordingFor, draft } = row;
  const leaving = useLeave();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [isTried, setTried] = useState(false);
  const name = wordingFor ?? "";
  const first = { identifier: name, title: name, text: "" };
  // A name that is too long is no identifier, so the person gives one.
  const start = typed ?? { ...first, identifier: context.wordingFaults(id, first).some(({ field }) => field === "identifier") ? "" : name };
  const value = draft ?? start;
  const faults = context.wordingFaults(id, value);
  // A form with the first words of Assist only is no draft.
  const change = (next: TypedWording) => context.setDraft(id, FIELDS.every((field) => next[field] === start[field]) ? undefined : next);
  const open = typed === undefined ? (row.can.endorsement ? RULES_TEXT.typeNewWording : RULES_TEXT.typeWording) : RULES_TEXT.changeWording;
  return (
    <>
      <div className="export-row">
        <button type="button" className="small-button" aria-expanded={isOpen} aria-controls={formId} aria-label={`${open}: ${label}`} onClick={() => setOpen(!isOpen)}>
          {open}
        </button>
        {typed !== undefined && (
          <button type="button" className="small-button" aria-label={`${RULES_TEXT.removeWording}: ${label}`} onClick={() => leaving.ask(removeWordingQuestion(), () => context.run(row, RULES_TEXT.done.removeWording(label), () => context.removeWording(id)))}>
            {RULES_TEXT.removeWording}
          </button>
        )}
      </div>
      {draft !== undefined && !isOpen && <p className="compare__note">{TEXT.notUsed}</p>}
      <LeaveBox leaving={leaving} />
      <form
        ref={form}
        id={formId}
        hidden={!isOpen}
        className="options-form rule-group__form"
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          const [fault] = faults;
          if (fault !== undefined) return form.current?.querySelector<HTMLElement>(`[name="${fault.field}"]`)?.focus();
          setOpen(false);
          setTried(false);
          context.run(row, RULES_TEXT.done.wording(value.identifier.trim()), () => context.setWording(id, value));
        }}
      >
        <p className="compare__note">{TEXT.note}</p>
        {FIELDS.map((field) => {
          const own = isTried ? faults.filter((fault) => fault.field === field).map(({ reason }) => reason) : [];
          const shared = {
            id: `${formId}-${field}`,
            name: field,
            value: value[field],
            "aria-invalid": own.length > 0,
            "aria-describedby": own.length > 0 ? `${formId}-${field}-fault` : undefined,
            onChange: ({ target }: { target: { value: string } }) => change({ ...value, [field]: target.value }),
          };
          return (
            <div key={field} className="build-field">
              <label htmlFor={shared.id}>{TEXT.fields[field]}</label>
              {field === "text" ? <textarea {...shared} rows={6} /> : <input {...shared} type="text" />}
              {own.length > 0 && (
                <p id={`${formId}-${field}-fault`} role="alert" className="error">
                  {own.join(" ")}
                </p>
              )}
            </div>
          );
        })}
        <div className="export-row">
          <button type="submit" className="small-button" aria-label={`${RULES_TEXT.saveWording}: ${label}`}>
            {RULES_TEXT.saveWording}
          </button>
        </div>
      </form>
    </>
  );
}
