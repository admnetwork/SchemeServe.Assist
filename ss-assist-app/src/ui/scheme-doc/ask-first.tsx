import { createContext, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { focusTitle } from "../parts/PanelHeader";

// The question before a change that drops the work of the person (slice 13 Task 34). It stands directly beside the control that asks, because
// the controls of the page can be some screens apart. It takes the focus, and the answer gives the focus back to the control.

// control has the data-control of the input. slot names the place of the question, and the controls of one item share it.
export type Asker = Readonly<{ slot: string; control: string }>;
// losesDecisions says that the change also drops the answers and the decisions for one insurer.
export type Guard = (alters: boolean, change: () => void, asker: Asker, losesDecisions?: boolean) => void;
type Ask = Asker & Readonly<{ text: string; yes: string; no: string; onYes: () => void; onNo: () => void }>;

export const AskContext = createContext<Ask | undefined>(undefined);

export function AskSlot({ slot }: { slot: string }) {
  const ask = useContext(AskContext);
  return ask?.slot === slot ? <Question {...ask} /> : null;
}

function Question({ text, yes, no, onYes, onNo }: Ask) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} role="alert" tabIndex={-1} className="spec__ask">
      <p>{text}</p>
      <div className="export-row">
        <button type="button" className="small-button" onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="small-button" onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}

const controlIn = (root: HTMLElement | null, name: string) => [...(root?.querySelectorAll<HTMLElement>("[data-control]") ?? [])].find(({ dataset }) => dataset.control === name);

// The title of the panel. In the workspace it is in the band above the panel, in the same section.
const titleOf = (root: HTMLElement | null) => (root?.closest(".panel--proposal") ?? root)?.querySelector<HTMLElement>("h1");

// Gives the focus back to a control. When the change took the control away, the title of its block gets the focus, and at last the title of the page.
export function useFocusBack(root: RefObject<HTMLElement | null>) {
  const [goal, setGoal] = useState<{ control: string; block?: string }>();
  useEffect(() => {
    if (goal === undefined) return;
    const title = [...(root.current?.querySelectorAll<HTMLElement>("section[aria-label]") ?? [])].find((one) => one.getAttribute("aria-label") === goal.block)?.querySelector<HTMLElement>("h2[tabindex]");
    for (const place of [controlIn(root.current, goal.control), title, titleOf(root.current)]) {
      if (place?.tagName === "H1") focusTitle(place);
      else place?.focus();
      if (place && document.activeElement === place) return;
    }
  }, [goal, root]);
  return (control: string) => setGoal({ control, block: controlIn(root.current, control)?.closest("section")?.getAttribute("aria-label") ?? undefined });
}
