import { fireEvent, screen } from "@testing-library/react";
import { STEP_TEXT } from "../src/ui/build/HandOverStep";

// A build of a specification blocks its import until the person reads the rules and the rates, or chooses these (slice 18 Task 9). A test
// that is not about them uses it.
export const importWithNoRules = () => {
  for (const name of [STEP_TEXT.withoutRules, STEP_TEXT.withoutRatings]) fireEvent.click(screen.getByRole("checkbox", { name }));
};
