import { fireEvent } from "@testing-library/react";
import { expect } from "vitest";

// Drags over a drop zone, onto its title, onto its first button, and out of it. The mark of the zone must stay on until the drag
// leaves the zone (src/ui/parts/useDropZone.ts).
export function expectSteadyMark(zone: HTMLElement): void {
  const isOver = () => zone.classList.contains("submission-drop__zone--over");
  const inside = [zone.querySelector(".submission-drop__title")!, zone.querySelector("button")!];
  expect(isOver()).toBe(false);
  fireEvent.dragEnter(zone, { relatedTarget: document.body });
  let last: Element = zone;
  for (const next of inside) {
    fireEvent.dragEnter(next, { relatedTarget: last });
    fireEvent.dragLeave(last, { relatedTarget: next });
    expect(isOver()).toBe(true);
    last = next;
  }
  fireEvent.dragLeave(last, { relatedTarget: document.body });
  expect(isOver()).toBe(false);
}
