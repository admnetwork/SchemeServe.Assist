import type { PageButton, PageDecision, PageMapping, PageSuggestion } from "./page-state";

// The choices of the start-to-end run. Each policy is fixed, so that two runs can be compared. It says nothing about the right answer for a
// real scheme. It reads the buttons and the lists of the page, so a new kind of decision needs no change here.
//
// Both policies:
// - A group and a pair get their first answer. Assist puts its default first, such as "Build all without the exception", or "Leave all out"
//   for the rules that need a fact that no question asks, and for the texts that do not say what to do.
// - A list with no value gets its first value, but an endorsement with a test wording comes last. So each referral has level 1, and a text with no endorsement gets the best match.
// - An item with a number is built when the page permits it. An item that the page cannot build is left out.
// - An age or a period with no date in the text counts at the start of the policy.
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
// - Before it leaves out a group with a rule that declines, it opens the group and adds the suggested question of that rule. A rule with no
//   suggested question still goes out, and overview.txt has each such decline at its top.
// - It types a test wording for an endorsement that has none, so that its rule and the import get a test. overview.txt has each one.
// - It keeps the rule that declines when the other rule of the pair refers the same answer.
// - It keeps the two rules of a pair whose limits are different. One of them can have the level of the specification, and the other one can
//   have a second line, so the choice of one rule loses something.
// - It decides each rule that tests only a part of its text alone. The same is true for a rule that applies to each case with an answer. A referral is built, because an underwriter then sees each case. Each
//   other rule is left out, because it can decline or change too many cases with no look of a person.
//   The page still offers a question that is in the build, so the run asks each rule one time, and not for a question of the first point.
// first takes the first answer each time, and adds no question. The first live run had this policy.

export type PolicyName = "careful" | "first";
export type TestWording = { identifier: string; fields: { at: number; value: string }[]; textAt: number };
// opens: the press only opens a part of the page, so it is no choice. adds: the press starts a reading.
export type Move = { decision: PageDecision; words: string; opens?: true; adds?: true; choose?: { at: number; value: string }; wording?: TestWording; press?: { index: number; name: string } };

export const TEST_WORDING = "TEST WORDING of the start-to-end run. Not an insurance wording.";
const NO_WORDING_GROUP = "no-wording";
const START = "start";

const NO_ANSWER = /^(Type or paste|Use this wording|Change the wording|Remove the wording|Add|Undo|Divide|Join|Take it out|Read this text again|Go to|Ask again|Put )/;
const BUILD = /^(Accept|Build|I read this text|Continue|Keep)/;
const ADD = /^Add (the question|it) and read /;
const IN_PART = /build it without that part|^(Refer|Decline) each case with these answers/i;

const answersOf = (buttons: readonly PageButton[]) => buttons.filter(({ name, isToggle }) => !isToggle && !NO_ANSWER.test(name));
const pressOf = (decision: PageDecision, button: PageButton | undefined): Move | undefined => button && { decision, words: button.name, press: { index: button.index, name: button.name } };

// What the run did before, for the careful policy. accepted: the questions that were in the build before the reading. asked: the decisions
// that added a question. askedTexts: the titles of the groups that did. wordings: the identifiers with a test wording.
export type Memory = { accepted: string[]; asked: Set<string>; askedTexts: string[]; wordings: string[] };
export const newMemory = (): Memory => ({ accepted: [], asked: new Set(), askedTexts: [], wordings: [] });
export const memoryKey = ({ kind, key }: Pick<PageDecision, "kind" | "key">) => `${kind} ${key}`;

// The move of the careful policy, "wait" for a group whose rules are open one by one, or undefined when the first answer is right.
function carefulMove(decision: PageDecision, { accepted, asked, askedTexts, wordings }: Memory): Move | "wait" | undefined {
  const { kind, buttons, text, question } = decision;
  const opening = (name: RegExp): Move | undefined => {
    const move = pressOf(decision, buttons.find((one) => one.isToggle && !one.isOpen && !one.isOff && name.test(one.name)));
    return move && { ...move, opens: true };
  };
  // The title of a group has its question.
  const isNew = !asked.has(memoryKey(decision)) && (kind === "group" ? !accepted.some((one) => text.includes(one)) : question !== null && !accepted.includes(question) && !askedTexts.some((one) => one.includes(question)));
  const add = isNew ? pressOf(decision, buttons.find((one) => ADD.test(one.name) && !one.isOff)) : undefined;
  if (add !== undefined) return { ...add, adds: true };
  if (kind === "group" && buttons.some(({ name }) => /^Build .* as they are\b/.test(name))) return opening(/^Decide each rule/) ?? "wait";
  const keeps = (action: string) => buttons.find(({ name, isOff }) => !isOff && name.startsWith(`Keep: ${action} `));
  if (kind === "pair" && keeps("Refers") !== undefined && keeps("Declines") !== undefined) return pressOf(decision, keeps("Declines"));
  if (kind === "pair" && text.includes("their limits are different")) return pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Keep the two rules")));
  if (kind === "group" && decision.key === NO_WORDING_GROUP) return opening(/^Decide each rule/) ?? "wait";
  if (kind !== "item") return undefined;
  const addForm = opening(/^Add a question/);
  if (addForm !== undefined) return addForm;
  const isInPart = buttons.some(({ name }) => IN_PART.test(name));
  if (isInPart && !text.startsWith("Refers ")) return pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Leave out")));
  // An endorsement of the specification comes first, for a text that names none.
  if ((decision.list?.values.length ?? 0) > 0) return undefined;
  const openForm = opening(/^Type or paste the wording/);
  if (openForm !== undefined || decision.wording === undefined) return openForm;
  const { identifier, title, textAt } = decision.wording;
  const save = pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Use this wording")));
  // A name that is too long is no identifier, so its field is empty.
  const name = identifier.value || `TEST-${wordings.length + 1}`;
  return save && { ...save, words: `Type a test wording: ${name}`, wording: { identifier: name, fields: [{ at: identifier.at, value: name }, { at: title.at, value: title.value || name }], textAt } };
}

// The items of a group that a person must look at before the group goes out: a rule that declines, whose suggested question is not in the build.
function declinesToAsk(decisions: readonly PageDecision[], memory: Memory): PageDecision[] {
  return decisions.filter((one) => {
    if (one.kind !== "item" || one.group === undefined || !one.text.startsWith("Declines ")) return false;
    const move = carefulMove(one, memory);
    return move !== undefined && move !== "wait" && (move.adds === true || (move.opens === true && move.words.startsWith("Add a question")));
  });
}
const leavesGroupOut = ({ kind, buttons }: PageDecision) => kind === "group" && (answersOf(buttons).find(({ isOff }) => !isOff)?.name.startsWith("Leave ") ?? false);

function moveFor(decision: PageDecision, policy: PolicyName, memory: Memory): Move | undefined {
  const { kind, list } = decision;
  const careful = policy === "careful" ? carefulMove(decision, memory) : undefined;
  if (careful === "wait") return undefined;
  if (careful !== undefined) return careful;
  const answers = answersOf(decision.buttons);
  const ready = answers.filter(({ isOff }) => !isOff);
  // The page has the start of the policy first now, and another order must not change the answer.
  const value = list?.values.includes(START) ? START : (list?.values.find((one) => !memory.wordings.includes(one)) ?? list?.values[0]);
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
  const asking = policy === "careful" ? declinesToAsk(decisions, memory) : [];
  for (const decision of decisions) {
    // Such a group, and its other rules, wait for the questions of its declines.
    const isGroupOut = leavesGroupOut(decision);
    const group = decision.kind === "group" ? decision.key : decision.group;
    const out = decisions.find((one) => one.kind === "group" && one.key === group);
    if (out !== undefined && leavesGroupOut(out) && asking.some((one) => one.group === group) && !asking.includes(decision)) continue;
    if (policy === "careful" && isGroupOut && decision.hasDecline === true && decision.key !== NO_WORDING_GROUP) {
      const each = decision.buttons.find(({ name, isToggle, isOpen, isOff }) => isToggle && !isOpen && !isOff && name.startsWith("Decide each rule"));
      const add = carefulMove(decision, memory);
      if (add !== undefined && add !== "wait") return add;
      if (each !== undefined) return { ...pressOf(decision, each)!, opens: true };
    }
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
