import { useId, useRef, useState } from "react";
import type { ActurisBuild, BuiltSection } from "../../domain/build/acturis-build";
import { defaultReasons, type BuildChoices, type ChoiceProblem, type OptionId } from "../../domain/build/choices";
import { reasonsOf } from "../../domain/build/conventions";
import { repeatedTexts } from "../../domain/build/repeated-texts";
import type { QuestionUnit } from "../../domain/build/units";
import { plural } from "../text";
import { groupRows, pageTargets, setGroup, setPage, setQuestion, type GroupRow } from "./choice-edits";
import { Disclosure, Problems, ReasonForm } from "./choice-parts";

// The choices for the questions and the pages of an Acturis build (slice 11 Task 25). Plan:
// docs/specs/doing/slice-11-build-from-specification-plan.md. Each group shows its default, its reason, and the count of
// its questions. The person can change the group, or open it and change one question. The questions of a group are not in
// the page until the person opens the group.

export const CHOICES_TEXT = {
  title: "Choices",
  lead: "Assist made a choice for each group of questions. You can go on with no change. A change applies at once and stays in this page only.",
  questions: "Questions",
  other: "Other questions",
  otherReason: "Each of these questions has one possible type. You can leave a question out.",
  own: (count: number) => `${plural(count, "question does", "questions do")} not follow the group`,
  isDefault: "Default",
  reason: "Reason for the default:",
  leaveOut: "Do not build",
  build: "Build the question",
  setBack: "Set back to the group",
  setBackOther: "Build this question again",
  ownChoice: "Fixed for this question",
  notBuilt: "Not built",
  leftOut: (reason: string) => `Not built. Reason: ${reason}`,
  repeated: "These CheckBoxes have the same text on one page, so a person cannot tell them apart on the quote:",
  pages: "Page split",
  pagesDefault: "One page for each section",
  pagesLead: "You can put two or more sections on one page. A MultiPage always has a page of its own.",
  ownPage: "Its own page",
  otherPage: "Uses another page",
  guests: (names: readonly string[]) => `This page also holds: ${names.join(", ")}. When you move this section, they move with it.`,
  onPage: (name: string) => `On the page "${name}"`,
} as const;

export type Change = (edit: (choices: BuildChoices) => BuildChoices) => void;

export type ChoicesViewProps = { units: readonly QuestionUnit[]; build: ActurisBuild; problems: readonly ChoiceProblem[]; choices: BuildChoices; onChange: Change };

export function ChoicesView({ units, build, problems, choices, onChange }: ChoicesViewProps) {
  const titleId = useId();
  const rows = groupRows(units, build, choices);
  const shared = build.sections.filter((section) => section.canShare);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {CHOICES_TEXT.title}
      </h2>
      <p className="compare__note">{CHOICES_TEXT.lead}</p>
      <h3 className="export-card__label">{CHOICES_TEXT.questions}</h3>
      <ul className="mapping-list" aria-label="Groups of questions">
        {rows.map((row) => (
          <GroupItem key={row.group?.id ?? "other"} row={row} build={build} problems={problems} choices={choices} onChange={onChange} />
        ))}
      </ul>
      {shared.length > 1 && <PageSplit build={build} sections={shared} onChange={onChange} />}
    </section>
  );
}

type GroupItemProps = Omit<ChoicesViewProps, "units"> & { row: GroupRow };

function GroupItem({ row: { group, questions, option, own, limits }, build, problems, choices, onChange }: GroupItemProps) {
  const reasonId = useId();
  const title = group?.title ?? CHOICES_TEXT.other;
  const isDefault = group === null || option === group.defaultOption;
  const names = new Map(questions.map((unit) => [unit.id, unit]));
  const repeated = group?.id === "multiple-answers" ? repeatedTexts(build) : [];
  return (
    <li className={rowClass(own > 0 || !isDefault)} aria-label={title}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{title}</span>
        <span className="mapping-row__source">{plural(questions.length, "question", "questions")}</span>
        {own > 0 && <span className="mapping-pill mapping-pill--choice">{CHOICES_TEXT.own(own)}</span>}
      </div>
      {group === null ? (
        <p className="compare__note">{CHOICES_TEXT.otherReason}</p>
      ) : (
        <>
          <div className="export-row">
            <select
              className="mapping-row__picker"
              aria-label={`Choice for ${title}`}
              aria-describedby={reasonId}
              value={option}
              onChange={(event) => onChange((old) => setGroup(old, group.id, event.target.value as OptionId))}
            >
              {group.options.map(({ id, label }) => (
                <option key={id} value={id}>
                  {id === group.defaultOption ? `${label} (default)` : label}
                </option>
              ))}
            </select>
          </div>
          <p id={reasonId} className="compare__note">{`${CHOICES_TEXT.reason} ${defaultReasons(group).join(" ")}`}</p>
        </>
      )}
      {limits.length > 0 && (
        <ul className="banner banner--unknown-outcome build-limits" aria-label={`What to know about ${title}`}>
          {limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
      )}
      {repeated.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{CHOICES_TEXT.repeated}</p>
          <ul className="build-limits" aria-label="CheckBoxes with the same text">
            {repeated.map(({ place, text, unitIds }) => (
              <li key={`${place}/${text}`}>{`"${text}" on the page "${place}": ${[...new Set(unitIds)].map((unitId) => questionName(names.get(unitId), unitId)).join(", ")}.`}</li>
            ))}
          </ul>
        </div>
      )}
      <Problems messages={problems.filter((problem) => problem.unitId === undefined && problem.group === (group?.id ?? null)).map((problem) => problem.message)} />
      <Disclosure label="the questions" of={title}>
        {() => (
          <ul className="build-list" aria-label={`Questions of ${title}`}>
            {questions.map((unit) => (
              <QuestionItem key={unit.id} unit={unit} group={group} build={build} problems={problems} choices={choices} onChange={onChange} />
            ))}
          </ul>
        )}
      </Disclosure>
    </li>
  );
}

function QuestionItem({ unit, group, build, problems, choices, onChange }: Omit<GroupItemProps, "row"> & { unit: QuestionUnit; group: GroupRow["group"] }) {
  // True while the person gives the reason. The question does not change until then.
  const [asking, setAsking] = useState(false);
  const control = useRef<HTMLSelectElement>(null);
  const resolved = build.resolved.get(unit.id);
  const own = Object.hasOwn(choices.questions, unit.id) ? choices.questions[unit.id] : undefined;
  const leftOut = resolved?.kind === "leave-out" ? resolved.reason : undefined;
  const name = questionName(unit, unit.id);
  const options = group?.options ?? [{ id: "", label: CHOICES_TEXT.build }];
  const option = own?.kind === "option" ? own.option : group === null ? "" : (choices.groups[group.id] ?? group.defaultOption);
  const set = (choice: Parameters<typeof setQuestion>[2]) => {
    setAsking(false);
    onChange((old) => setQuestion(old, unit.id, choice));
    // The button or the form that the person used goes, so the focus goes to the control of the question.
    control.current?.focus();
  };
  return (
    <li className="build-item" aria-label={name}>
      <div className="mapping-row__head">
        <span className="build-item__name">{unit.question}</span>
        <span className="mapping-row__source">{placeName(unit)}</span>
        {unit.answers.length > 0 && <span className="mapping-row__source">{plural(unit.answers.length, "answer", "answers")}</span>}
        {own !== undefined && <span className="mapping-pill mapping-pill--choice">{own.kind === "leave-out" ? CHOICES_TEXT.notBuilt : CHOICES_TEXT.ownChoice}</span>}
      </div>
      <div className="export-row">
        <select
          ref={control}
          className="mapping-row__picker"
          aria-label={`Choice for ${name}`}
          value={asking || leftOut !== undefined ? "leave-out" : option}
          onChange={({ target: { value } }) => {
            if (value === "leave-out") setAsking(leftOut === undefined);
            else if (asking && value === option) setAsking(false);
            else set(group === null ? undefined : { kind: "option", option: value as OptionId });
          }}
        >
          {options.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          <option value="leave-out">{CHOICES_TEXT.leaveOut}</option>
        </select>
        {own !== undefined && (
          <button type="button" className="small-button" aria-label={`${group === null ? CHOICES_TEXT.setBackOther : CHOICES_TEXT.setBack}: ${name}`} onClick={() => set(undefined)}>
            {group === null ? CHOICES_TEXT.setBackOther : CHOICES_TEXT.setBack}
          </button>
        )}
      </div>
      {asking && <ReasonForm of={name} onReason={(reason) => set({ kind: "leave-out", reason })} />}
      {leftOut !== undefined && <p className="compare__note">{CHOICES_TEXT.leftOut(leftOut)}</p>}
      <Problems messages={problems.filter((problem) => problem.unitId === unit.id).map((problem) => problem.message)} />
    </li>
  );
}

// sections holds the sections that can share a page.
function PageSplit({ build, sections, onChange }: Pick<ChoicesViewProps, "build" | "onChange"> & { sections: readonly BuiltSection[] }) {
  const changed = sections.filter((section) => section.onPageOf !== null).length;
  const guestsOf = ({ firstUnitId }: BuiltSection) => sections.filter((other) => other.onPageOf === firstUnitId).map((other) => other.name);
  return (
    <>
      <h3 className="export-card__label">{CHOICES_TEXT.pages}</h3>
      <div className={rowClass(changed > 0)} role="group" aria-label={CHOICES_TEXT.pages}>
        <div className="mapping-row__head">
          <span className="mapping-row__name">{CHOICES_TEXT.pagesDefault}</span>
          <span className="mapping-row__source">{plural(sections.length, "section", "sections")}</span>
          {changed > 0 && <span className="mapping-pill mapping-pill--choice">{plural(changed, "section uses another page", "sections use another page")}</span>}
        </div>
        <p className="compare__note">{`${CHOICES_TEXT.reason} ${reasonsOf(["page-per-section"]).join(" ")} ${CHOICES_TEXT.pagesLead}`}</p>
        <Disclosure label="the page of each section">
          {() => (
            <ul className="build-list" aria-label="Page of each section">
              {sections.map((section) => (
                <li key={section.firstUnitId} className="build-item" aria-label={section.name}>
                  <div className="export-row">
                    <span className="build-item__name">{section.name}</span>
                    <select
                      className="mapping-row__picker"
                      aria-label={`Page of ${section.name}`}
                      value={section.onPageOf ?? ""}
                      onChange={({ target: { value } }) => onChange((old) => setPage(old, section.firstUnitId, value === "" ? undefined : value))}
                    >
                      <option value="">{CHOICES_TEXT.ownPage}</option>
                      {pageTargets(build, section).map((other) => (
                        <option key={other.firstUnitId} value={other.firstUnitId}>
                          {CHOICES_TEXT.onPage(other.name)}
                        </option>
                      ))}
                    </select>
                    {section.onPageOf !== null && <span className="mapping-pill mapping-pill--choice">{CHOICES_TEXT.otherPage}</span>}
                  </div>
                  {guestsOf(section).length > 0 && <p className="compare__note">{CHOICES_TEXT.guests(guestsOf(section))}</p>}
                </li>
              ))}
            </ul>
          )}
        </Disclosure>
      </div>
    </>
  );
}

function rowClass(changed: boolean): string {
  return `mapping-row ${changed ? "mapping-row--choice" : "mapping-row--matched"}`;
}

// The parts below the product, and the row, because a question text can occur again in one part.
function placeName({ partPath, row }: QuestionUnit): string {
  return [...partPath.slice(partPath.length > 1 ? 1 : 0), `row ${row}`].join(" / ");
}

function questionName(unit: QuestionUnit | undefined, id: string): string {
  return unit === undefined ? id : `${unit.question} (${placeName(unit)})`;
}
