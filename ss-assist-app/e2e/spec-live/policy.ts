import type { PageButton, PageDecision, PageMapping, PageSuggestion } from "./page-state";

// The choices of the start-to-end run. Each policy is fixed, so that two runs can be compared. It says nothing about the right answer for a
// real scheme. It reads the buttons and the lists of the page, so a new kind of decision needs no change here.
//
// Both policies:
// - A group and a pair get their first answer. Assist puts its default first, such as "Build all without the exception", or "Leave all out"
//   for the rules that need a fact that no question asks, and for the texts that do not say what to do.
// - A list with no value gets its first value. So each referral has level 1, and a text with no endorsement gets the best match.
// - An item with a number is built when the page permits it. An item that the page cannot build is left out.
// - A decision of the rating gets the answer of its button. A rate with no value and no such button is left out with its item. A table that
//   gives the price of a cover is never left out, so the run then stops at the rating (steps.ts).
// - Words of the specification that a price does not use get the answer to use the price without them. run.json and overview.txt have each
//   quote, so a person can check them.
// - An option that a rate table does not name keeps the default, which refers the case. overview.txt has each one.
// - A cover with no price and a cell that refers keep the default of Assist, which refers the case.
//
// careful, the default, acts as a careful person:
// - It accepts each suggested question before the reading of the rules, but not one that can repeat a question of the build. After the
//   reading, it adds a question that comes from the text of a rule, and Assist reads that text again.
// - It keeps the rule that declines when the other rule of the pair refers the same answer.
// - It keeps the two rules of a pair whose limits are different. One of them can have the level of the specification, and the other one can
//   have a second line, so the choice of one rule loses something.
// - It decides each rule that tests only a part of its text alone. The same is true for a rule that applies to each case with an answer. A referral is built, because an underwriter then sees each case. Each
//   other rule is left out, because it can decline or change too many cases with no look of a person.
//   The page still offers a question that is in the build, so the run asks each rule one time, and not for a question of the first point.
// first takes the first answer each time, and adds no question. The first live run had this policy.

export type PolicyName = "careful" | "first";
// opens: the press only opens a part of the page, so it is no choice. adds: the press starts a reading.
export type Move = { decision: PageDecision; words: string; opens?: true; adds?: true; choose?: { at: number; value: string }; press?: { index: number; name: string } };

const NO_ANSWER = /^(Add|Undo|Divide|Join|Take it out|Read this text again|Go to|Ask again|Put )/;
const BUILD = /^(Accept|Build|I read this text|Continue|Keep)/;
const ADD = /^Add (the question|it) and read /;
const IN_PART = /build it without that part|^(Refer|Decline) each case with these answers/i;

const answersOf = (buttons: readonly PageButton[]) => buttons.filter(({ name, isToggle }) => !isToggle && !NO_ANSWER.test(name));
const pressOf = (decision: PageDecision, button: PageButton | undefined): Move | undefined => button && { decision, words: button.name, press: { index: button.index, name: button.name } };

// What the run did before, for the careful policy. accepted: the questions that were in the build before the reading. asked: the decisions
// that added a question.
export type Memory = { accepted: string[]; asked: Set<string> };
export const newMemory = (): Memory => ({ accepted: [], asked: new Set() });
export const memoryKey = ({ kind, key }: Pick<PageDecision, "kind" | "key">) => `${kind} ${key}`;

// The move of the careful policy, "wait" for a group whose rules are open one by one, or undefined when the first answer is right.
function carefulMove(decision: PageDecision, { accepted, asked }: Memory): Move | "wait" | undefined {
  const { kind, buttons, text, question } = decision;
  const opening = (name: RegExp): Move | undefined => {
    const move = pressOf(decision, buttons.find((one) => one.isToggle && !one.isOpen && !one.isOff && name.test(one.name)));
    return move && { ...move, opens: true };
  };
  // The title of a group has its question.
  const isNew = !asked.has(memoryKey(decision)) && (kind === "group" ? !accepted.some((one) => text.includes(one)) : question !== null && !accepted.includes(question));
  const add = isNew ? pressOf(decision, buttons.find((one) => ADD.test(one.name) && !one.isOff)) : undefined;
  if (add !== undefined) return { ...add, adds: true };
  if (kind === "group" && buttons.some(({ name }) => /^Build .* as they are\b/.test(name))) return opening(/^Decide each rule/) ?? "wait";
  const keeps = (action: string) => buttons.find(({ name, isOff }) => !isOff && name.startsWith(`Keep: ${action} `));
  if (kind === "pair" && keeps("Refers") !== undefined && keeps("Declines") !== undefined) return pressOf(decision, keeps("Declines"));
  if (kind === "pair" && text.includes("their limits are different")) return pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Keep the two rules")));
  if (kind !== "item") return undefined;
  const addForm = opening(/^Add a question/);
  if (addForm !== undefined) return addForm;
  const isInPart = buttons.some(({ name }) => IN_PART.test(name));
  return isInPart && !text.startsWith("Refers ") ? pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Leave out"))) : undefined;
}

function moveFor(decision: PageDecision, policy: PolicyName, memory: Memory): Move | undefined {
  const { kind, list } = decision;
  const careful = policy === "careful" ? carefulMove(decision, memory) : undefined;
  if (careful === "wait") return undefined;
  if (careful !== undefined) return careful;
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
export function nextMove(decisions: readonly PageDecision[], policy: PolicyName = "careful", memory: Memory = newMemory()): Move | undefined {
  for (const decision of decisions) {
    const move = moveFor(decision, policy, memory);
    if (move !== undefined) return move;
  }
  return undefined;
}

// The next suggested question to accept. After each one, the page says which other ones can now be the same.
export const nextSuggestion = (suggestions: readonly PageSuggestion[]): PageSuggestion | undefined => suggestions.find(({ isAsked, button }) => !isAsked && !button.isOff);

// The next choice for an item of the mapping review: a value of its list, else a target that Assist found, else the list of the environment.
export function nextMapping(mappings: readonly PageMapping[]): { name: string; words: string; choose?: { at: number; value: string }; toggle?: number } | undefined {
  for (const { name, radios, list } of mappings) {
    const [value] = list?.values ?? [];
    if (list !== null && value !== undefined) return { name, words: value, choose: { at: list.at, value } };
    const radio = [/^Use /, /^Pick another /].flatMap((words) => radios.find((one) => words.test(one.name) && !one.isOn) ?? [])[0];
    if (radio !== undefined) return { name, words: radio.name, toggle: radio.index };
  }
  return undefined;
}
