import { fireEvent, screen, within } from "@testing-library/dom";

// The rows of the mapping review in a test of a view (slice 19 Task 8). An item that needs nothing is one line, with its
// choices behind Change, and many such items share one line.

type Scope = { queryAllByRole: ReturnType<typeof within>["queryAllByRole"] };

// Opens each shared line of the review, so that each item has its own row.
export function openLines(scope: Scope = screen): void {
  for (const button of scope.queryAllByRole("button", { name: /^Show \d+ .+, (Matched|Create|Broken)/ })) fireEvent.click(button);
}

// One row by its label, open to its choices and its full text.
export function openRow(name: string, scope: Scope = screen) {
  if (scope.queryAllByRole("listitem", { name }).length === 0) openLines(scope);
  const [row] = scope.queryAllByRole("listitem", { name });
  if (!row) throw new Error(`The review has no row "${name}".`);
  for (const button of within(row).queryAllByRole("button", { name: /^(Change|More) /, expanded: false })) fireEvent.click(button);
  return within(row);
}

// Picks a target item of the list for an insurer or a lookup.
export function pickTarget(name: string, label: string, value: string, scope: Scope = screen): void {
  const pick = openRow(name, scope).queryByRole("radio", { name: /^Pick another/ });
  if (pick && !(pick as HTMLInputElement).checked) fireEvent.click(pick);
  fireEvent.change(openRow(name, scope).getByRole("combobox", { name: label }), { target: { value } });
}

// The target id in the head of a row, and not an id in a choice of the row. Undefined when the row has no target.
export function targetIdOf(row: Element | null): string | undefined {
  return row?.querySelector(".map-row__target-id > .mono:last-child")?.textContent ?? undefined;
}
