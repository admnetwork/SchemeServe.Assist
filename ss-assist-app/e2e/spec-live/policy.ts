import type { PageDecision } from "./page-state";

// The choices of the start-to-end run in the review of the rules. It is a fixed policy, so that two runs can be compared: build all without
// the exception, leave out what the underwriter decides, give each referral level 1, and keep the first rule of a pair. It says nothing
// about the right answer for a real scheme.

export const LEVEL = "1";

export type Move = { decision: PageDecision; words: string; levelAt?: number; press?: { index: number; name: string } };

// The words at the start of the button, the best first.
const GROUP = ["Build ", "Leave ", "Keep "];
const ITEM = ["Build it without that part", "Accept", "I read this text, go on", "Continue without this rule", "Leave out"];

function moveFor(decision: PageDecision): Move | undefined {
  const { kind, buttons, levelAt } = decision;
  const usable = buttons.filter(({ isOff }) => !isOff);
  const press = (...starts: string[]): Move | undefined => {
    const found = starts.map((start) => usable.find(({ name }) => name.startsWith(start))).find((one) => one !== undefined);
    return found && { decision, words: found.name, press: { index: found.index, name: found.name } };
  };
  if (kind === "pair") return press("Keep: ");
  if (levelAt !== null) {
    if (kind === "item") return { decision, words: `Authority level ${LEVEL}`, levelAt };
    // The button is off before the choice of the level.
    const set = buttons.find(({ name }) => name.startsWith("Set the level of "));
    return set && { decision, words: `Authority level ${LEVEL}`, levelAt, press: { index: set.index, name: set.name } };
  }
  return press(...(kind === "group" ? GROUP : ITEM));
}

// The next choice, or undefined when no open decision of the page has a choice of the policy.
export function nextMove(decisions: readonly PageDecision[]): Move | undefined {
  return decisions.map(moveFor).find((move) => move !== undefined);
}
