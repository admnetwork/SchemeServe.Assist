import { fireEvent, screen, within } from "@testing-library/react";

// "Open or find" through the whole page, for a test that needs a case or the case list (slice 19 Task 30).

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

// The find panel of the open scheme: its case list, with the tabs "Client name" and "Case id".
export function listCases(): void {
  press("Open or find");
  press("List the cases of this scheme");
}

// Type a text in the search over the page.
export function findText(text: string): void {
  press("Open or find");
  fireEvent.change(screen.getByLabelText("Case id"), { target: { value: text } });
  press("Find");
}

// Open a case by its id with the search. It needs no open scheme.
export async function findCase(caseId: number): Promise<void> {
  findText(String(caseId));
  const found = within(screen.getByRole("region", { name: "Case with this case id" }));
  fireEvent.click(await found.findByRole("button", { name: new RegExp(`\\bcase ${caseId}\\b`) }));
}
