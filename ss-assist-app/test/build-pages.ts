import { fireEvent, screen } from "@testing-library/react";
import { SPEC_BUILD_TEXT } from "../src/ui/build/spec-build-text";

// The pages of a specification build are closed lines, and "What to check" is a closed card (slice 19 Task 16). A test that is about
// their content opens all of them first.
export function openPages(): void {
  for (const line of document.querySelectorAll('[data-page][aria-expanded="false"]')) fireEvent.click(line);
  const review = screen.queryByRole("button", { name: `Show ${SPEC_BUILD_TEXT.review}` });
  if (review !== null) fireEvent.click(review);
}
