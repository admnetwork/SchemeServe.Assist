// Task 9s: the fact link of a reason line shows the row of the fact. The mapped facts stand in closed page groups, so
// the link opens the group of the row, scrolls to the row, and moves the focus to its first control. The first row of
// a split fact is enough. A fact with no mapped row falls back to its row in the lists of open facts. A fact with
// neither row gets an announcement (review O3).

export const FACT_NOT_SHOWN = "The fact is not shown in the review.";

function rowOf(attribute: "factId" | "issueFactId", factId: string): HTMLElement | undefined {
  const selector = attribute === "factId" ? "[data-fact-id]" : "[data-issue-fact-id]";
  return [...document.querySelectorAll<HTMLElement>(selector)].find((element) => element.dataset[attribute] === factId);
}

export function showFactRow(factId: string, announce: (text: string) => void): void {
  const row = rowOf("factId", factId) ?? rowOf("issueFactId", factId);
  if (row === undefined) {
    announce(FACT_NOT_SHOWN);
    return;
  }
  const group = row.closest("details");
  if (group !== null && !group.open) group.open = true;
  // jsdom has no scrollIntoView.
  row.scrollIntoView?.({ block: "nearest" });
  row.querySelector<HTMLElement>("button, [tabindex]")?.focus();
}
