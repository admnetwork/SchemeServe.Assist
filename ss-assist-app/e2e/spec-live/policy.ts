import type { PageButton, PageDecision } from "./page-state";

// The choices of the start-to-end run. It is a fixed policy, so that two runs can be compared. It says nothing about the right answer for a
// real scheme. It reads the buttons and the lists of the page, so a new kind of decision needs no change here:
// - A group and a pair get their first answer. Assist puts its default first, such as "Build all without the exception" or "Leave all out".
// - No answer adds a question, because the run must not start a new reading for each rule.
// - A list with no value gets its first value. So each referral has level 1, and a text with no endorsement gets the best match.
// - An item with a number, a missing part, or a missing question is built when the page permits it. Otherwise the run leaves it out.

export type Move = { decision: PageDecision; words: string; choose?: { at: number; value: string }; press?: { index: number; name: string } };

const NO_ANSWER = /^(Add|Undo|Divide|Join|Take it out|Read this text again|Go to|Ask again|Put )/;
const BUILD = /^(Accept|Build|I read this text|Continue|Keep)/;

const answersOf = (buttons: readonly PageButton[]) => buttons.filter(({ name, isToggle }) => !isToggle && !NO_ANSWER.test(name));
const pressOf = (decision: PageDecision, button: PageButton | undefined): Move | undefined => button && { decision, words: button.name, press: { index: button.index, name: button.name } };

function moveFor(decision: PageDecision): Move | undefined {
  const { kind, list } = decision;
  const answers = answersOf(decision.buttons);
  const ready = answers.filter(({ isOff }) => !isOff);
  const [value] = list?.values ?? [];
  if (list !== null && value !== undefined) {
    const chosen: Move = { decision, words: `${list.name.split(":")[0]}: ${value}`, choose: { at: list.at, value } };
    // The list of a group has its own button, and the button is off before the choice.
    if (kind === "item") return chosen;
    const send = answers.find(({ isOff }) => isOff);
    if (send !== undefined) return { ...chosen, press: { index: send.index, name: send.name } };
  }
  return pressOf(decision, (kind === "item" ? ready.find(({ name }) => BUILD.test(name)) : undefined) ?? ready[0]);
}

// The next choice, or undefined when no open decision of the page has a choice of the policy.
export function nextMove(decisions: readonly PageDecision[]): Move | undefined {
  return decisions.map(moveFor).find((move) => move !== undefined);
}
