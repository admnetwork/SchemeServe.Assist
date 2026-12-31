import { fireEvent, screen, within } from "@testing-library/react";

// The second button of the question before a click drops work in progress (src/ui/parts/LeaveBox.tsx). It fails when the page
// does not ask, so a test that uses it also proves the question.
export function leaveWork(): void {
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /^Yes, / }));
}
