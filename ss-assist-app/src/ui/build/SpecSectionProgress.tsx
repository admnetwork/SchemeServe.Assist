import type { SpecSection } from "../../domain/build/spec-sections";
import { sectionProgress, type SectionProgress } from "../../jobs/build/spec-progress";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import { Card } from "../bundle/Card";
import { useStepFold } from "../bundle/useStepFold";
import { UnitRows, type UnitTone } from "../parts/UnitProgress";

// The state of each section of the plan (BU6 of slice 19, artboard A03), with one line of counts below the rows.

const TONES: Record<SectionProgress["state"], UnitTone> = { done: "done", part: "part", out: "out", running: "running", waiting: "waiting", failed: "failed" };
const STATE_TEXT: Record<SectionProgress["state"], string> = { done: "Built", part: "Built in part", out: "Not built", running: "In progress", waiting: "Waiting", failed: "Failed" };
const ORDER: readonly SectionProgress["state"][] = ["done", "part", "out", "running", "waiting", "failed"];
const NOT_STARTED = "Not started";

export const PROGRESS_TEXT = { title: "Sections of the plan", list: "State of each section" } as const;

// isRunning: Assist builds now. A section with no call yet waits, and after the run it is not started.
export function SpecSectionProgress({ spec, sections, isRunning }: { spec: SpecBuildState; sections: readonly SpecSection[]; isRunning: boolean }) {
  const states = sectionProgress(spec);
  const titles = new Map(sections.map(({ id, title }) => [id, title]));
  const textOf = (state: SectionProgress["state"]) => (state === "waiting" && !isRunning ? NOT_STARTED : STATE_TEXT[state]);
  const line = ORDER.flatMap((state) => {
    const count = states.filter((one) => one.state === state).length;
    return count === 0 ? [] : [`${count} ${textOf(state).toLowerCase()}`];
  }).join(", ");
  const { fold } = useStepFold({ startsFolded: !isRunning, line });
  return (
    <Card title={PROGRESS_TEXT.title} fold={fold}>
      <UnitRows label={PROGRESS_TEXT.list} className="section-units" rows={states.map(({ sectionId, state }) => ({ key: sectionId, name: titles.get(sectionId) ?? sectionId, tone: TONES[state], stateText: textOf(state) }))} />
      <p className="compare__note">{line}</p>
    </Card>
  );
}
