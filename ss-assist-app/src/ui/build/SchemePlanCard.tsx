import { useId } from "react";
import type { SchemePartKind, SchemePlan } from "../../domain/build/scheme-plan";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { BuildAll } from "../../jobs/build/useBuildAll";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The plan of the whole scheme (slice 11): each part that Assist builds, its sections, and its state. It shows before the first model call, and
// it stays at the top of the build. The person builds everything, or one part at a time.

// - none: the specification has nothing for the part. out: the person chose the import without the part.
// - later: the part needs the questions of the build first. open: the part is built, and count decisions wait for the person.
export type PartState = { state: "start" | "later" | "working" | "stopped" | "none" | "out" | "with-rules" } | { state: "built"; count: number };
// go is absent when the page has no place for the part yet. build is absent when the part does not start by itself.
export type PartActions = { build?: () => void; go?: () => void };

export const SCHEME_PLAN_TEXT = {
  title: "What Assist builds",
  lead: "These are all the parts of the scheme. Build everything, or build one part at a time. Nothing goes to SchemeServe before you confirm the import.",
  order: "The questions come first, because each rule and each price uses a question.",
  all: "Build everything",
  rest: "Build the rest",
  stop: "Stop after this step",
  on: "Assist builds all the parts, one after the other. It keeps each decision for you, and the import waits for you.",
  stoppedAt: (part: string) => `Assist stopped at "${part}". Look at that part, or press the button to go on.`,
  added: (count: number) => `Assist added ${plural(count, "question", "questions")} that the specification needs but does not ask for.`,
  toAdded: "Look at the added questions",
  names: { questions: "Questions", rules: "Rules and warnings", endorsements: "Endorsements", rating: "Rating", documents: "Documents" } satisfies Record<SchemePartKind, string>,
  build: (name: string) => `Build: ${name}`,
  go: (name: string) => `Go to: ${name}`,
  states: { start: "Ready to build", later: "After the questions", "with-rules": "With the rules", working: "Assist works on it", stopped: "Not complete", none: "Nothing found", out: "Not in the import" },
  built: (count: number) => (count === 0 ? "Built" : `Built, ${plural(count, "decision", "decisions")} for you`),
  sections: (name: string, count: number) => `the sections for ${name} (${count})`,
  documents: { statement: "Statement of Fact", schedule: "Policy Schedule" },
  notUsedLabel: (count: number) => `the sections with no part of their own (${count})`,
  notUsedLead: "Assist builds no question, price, or document from these sections. It still reads them for rules.",
} as const;

// What the specification has for a part, in one line.
function foundText({ parts, open }: SchemePlan, kind: SchemePartKind): string {
  const part = parts.find((one) => one.kind === kind)!;
  const count = part.sectionIds?.length ?? 0;
  const from = `From ${plural(count, "section", "sections")}.`;
  switch (part.kind) {
    case "questions":
      return part.sectionIds === null ? `Assist first decides which sections ask for something. ${plural(open.length, "section has", "sections have")} no other part.` : `${plural(part.pages, "page", "pages")}. ${from}`;
    case "rules":
      return `Assist reads every section for rules.${part.parts.length === 0 ? "" : ` ${part.parts.map((one) => SPEC_PLAN_TEXT.part(one)).join(", ")}.`}`;
    case "endorsements":
      return `Assist builds them with the rules.${count === 0 ? "" : ` ${from}`}`;
    case "rating":
      return count === 0 ? "Assist found no rate in the text." : `${plural(count, "section", "sections")} can have a rate or a charge.`;
    case "documents":
      return `${part.documents.length === 0 ? `${SCHEME_PLAN_TEXT.documents.statement} and ${SCHEME_PLAN_TEXT.documents.schedule}, with the standard content.` : `${part.documents.map((one) => SCHEME_PLAN_TEXT.documents[one]).join(" and ")}. ${from}`}`;
  }
}

type Props = { plan: SchemePlan; sections: readonly SpecSection[]; states: Record<SchemePartKind, PartState>; actions: Record<SchemePartKind, PartActions>; all: BuildAll; off: boolean; onAdded?: () => void };

export function SchemePlanCard({ plan, sections, states, actions, all, off, onAdded }: Props) {
  const id = useId();
  const titles = new Map(sections.map((section) => [section.id, section.title]));
  const list = (label: string, ids: readonly string[]) => (
    <ul className="build-limits" aria-label={label}>
      {ids.map((one) => (
        <li key={one}>{titles.get(one) ?? one}</li>
      ))}
    </ul>
  );
  const isStarted = states.questions.state !== "start";
  const isLeft = Object.values(states).some(({ state }) => !["built", "none", "out"].includes(state));
  const isPlanned = plan.parts.some(({ kind, sectionIds }) => kind === "questions" && sectionIds !== null);
  return (
    <section className="export-card" aria-labelledby={id} data-scheme-plan="">
      <h2 id={id} className="export-card__title">
        {SCHEME_PLAN_TEXT.title}
      </h2>
      <p className="compare__note">{SCHEME_PLAN_TEXT.lead}</p>
      <p className="compare__note">{SCHEME_PLAN_TEXT.order}</p>
      <ul className="build-list" aria-label={SCHEME_PLAN_TEXT.title}>
        {plan.parts.map(({ kind, sectionIds }) => {
          const [name, own, { build, go }] = [SCHEME_PLAN_TEXT.names[kind], states[kind], actions[kind]];
          const isOpen = own.state === "built" && own.count > 0;
          return (
            <li key={kind} className="build-item scheme-plan__part" aria-label={name}>
              <div className="scheme-plan__head">
                <span className="build-item__name">{name}</span>
                <span className={`mapping-pill${isOpen || own.state === "stopped" ? " mapping-pill--choice" : own.state === "built" ? " mapping-pill--matched" : " mapping-pill--quiet"}`}>{own.state === "built" ? SCHEME_PLAN_TEXT.built(own.count) : SCHEME_PLAN_TEXT.states[own.state]}</span>
                {build !== undefined && (
                  <button type="button" className="small-button" disabled={off || all.isOn || own.state !== "start"} onClick={build}>
                    {SCHEME_PLAN_TEXT.build(name)}
                  </button>
                )}
                {build === undefined && go !== undefined && (
                  <button type="button" className="small-button" onClick={go}>
                    {SCHEME_PLAN_TEXT.go(name)}
                  </button>
                )}
              </div>
              <span className="mapping-row__source">{foundText(plan, kind)}</span>
              {sectionIds !== null && sectionIds.length > 0 && <Disclosure label={SCHEME_PLAN_TEXT.sections(name, sectionIds.length)}>{() => list(`Sections for ${name}`, sectionIds)}</Disclosure>}
            </li>
          );
        })}
      </ul>
      {isPlanned && plan.open.length > 0 && (
        <Disclosure label={SCHEME_PLAN_TEXT.notUsedLabel(plan.open.length)}>
          {() => (
            <>
              <p className="compare__note">{SCHEME_PLAN_TEXT.notUsedLead}</p>
              {list("Sections with no part of their own", plan.open)}
            </>
          )}
        </Disclosure>
      )}
      {all.added > 0 && (
        <div className="export-row">
          <span className="compare__note">{SCHEME_PLAN_TEXT.added(all.added)}</span>
          {onAdded && (
            <button type="button" className="small-button" onClick={onAdded}>
              {SCHEME_PLAN_TEXT.toAdded}
            </button>
          )}
        </div>
      )}
      <div className="export-row">
        {all.isOn ? (
          <button type="button" className="small-button" onClick={all.stop}>
            {SCHEME_PLAN_TEXT.stop}
          </button>
        ) : (
          isLeft && (
            <button type="button" className="primary-button primary-button--small" disabled={off} onClick={all.start}>
              {isStarted ? SCHEME_PLAN_TEXT.rest : SCHEME_PLAN_TEXT.all}
            </button>
          )
        )}
        <span role="status" aria-label={SCHEME_PLAN_TEXT.title} className="mapping-row__source">
          {all.isOn ? SCHEME_PLAN_TEXT.on : all.stoppedAt === undefined ? "" : SCHEME_PLAN_TEXT.stoppedAt(SCHEME_PLAN_TEXT.names[all.stoppedAt])}
        </span>
      </div>
    </section>
  );
}
