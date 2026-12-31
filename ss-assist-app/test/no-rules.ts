import { fireEvent, screen } from "@testing-library/react";
import { STEP_TEXT } from "../src/ui/build/HandOverStep";

// A build of a specification blocks its import until the person reads the rules, or chooses this (slice 18 Task 9). A test that is not about
// the rules uses it.
export const importWithNoRules = () => fireEvent.click(screen.getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
