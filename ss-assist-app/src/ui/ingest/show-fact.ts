// Task 9s: the fact link of a reason line shows the row of the fact. The mapped facts stand in closed page groups, so
// the link opens the group of the row, scrolls to the row, and moves the focus to its first control. The first row of
// a split fact is enough.
export function showFactRow(factId: string): void {
  const row = [...document.querySelectorAll<HTMLElement>("[data-fact-id]")].find((element) => element.dataset.factId === factId);
  if (row === undefined) return;
  const group = row.closest("details");
  if (group !== null && !group.open) group.open = true;
  // jsdom has no scrollIntoView.
  row.scrollIntoView?.({ block: "nearest" });
  row.querySelector<HTMLElement>("button, [tabindex]")?.focus();
}
