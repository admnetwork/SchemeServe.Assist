import type { PageButton, PageDecision, PageDialog, PageMapping, PageRule, PageSuggestion } from "./page-state";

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
//   gives the price of a cover goes out too, because the cover then refers. When the page shows no referral for it, the run stops (steps.ts).
// - Words of the specification that a price does not use get the answer to use the price without them. run.json and overview.txt have each
//   quote, so a person can check them.
// - The page asks what the rate of a band is on, or what the limits of slices are for, only when the text does not say it. Each answer gives
//   another price, so the run refers each case with the cover. overview.txt has the question with its two example prices under "What was left out".
// - An option that a rate table does not name keeps the default, which refers the case. overview.txt has each one.
// - A cover with no price and a cell that refers keep the default of Assist, which refers the case.
// - When two or more questions can give the amount of a rule, the one that asks for an estimate or for the coming period gives it. With no such
//   question, or with more than one, each rule keeps the question that it has. The first one can be the amount of last year. overview.txt has
//   each choice with all the questions. When the page does not show which question the rule has, the run stops.
//
// careful, the default, acts as a careful person:
// - It accepts each suggested question before the reading of the rules. After the reading, it adds a question that comes from the text of a
//   rule, and Assist reads that text again. When the page asks if a question of the build gives the same fact, it uses the question of the
//   build. A rule that still has no fact then goes out or loses a part, and the run writes no question for it. The choices have both texts.
// - Before it leaves out a group with a rule that declines, it opens the group and adds the suggested question of that rule.
// - When no suggested question solves a decline, it writes a Yes/No question from the text of that rule, and Assist reads the text again. The
//   referrals and the declines that lack the same fact get the question too, when the page shows the same words for it. Each decline
//   gives one question. A decline that is still not built goes out, and overview.txt has it at its top.
// - It builds a rule for each row when the text can also be about all the rows. The rule can then apply to more cases, but it is not lost.
// - It keeps the narrow rule of a pair that adds the same endorsement, because its text is more exact. The choices have the two quotes.
// - It types a test wording for an endorsement that has none, so that its rule and the import get a test. overview.txt has each one.
//   The same is true when the page says that no endorsement of the list matches the text.
// - It keeps the rule that declines when the other rule of the pair refers the same answer.
// - It keeps the two rules of a pair whose limits are different. One of them can have the level of the specification, and the other one can
//   have a second line, so the choice of one rule loses something.
// - It decides each rule that tests only a part of its text alone. The same is true for a rule that applies to each case with an answer, and for one that
//   tests each answer of a total alone. A referral is built, because an underwriter then sees each case. Each
//   other rule is left out, because it can decline or change too many cases with no look of a person.
//   The page still offers a question that is in the build, so the run asks each rule one time, and not for a question of the first point.
// - The page can ask if one limit is for each of two answers, or for their total. With a word for a sum in the quoted text, it adds a question for
//   the total. With no such word, it takes each answer alone. overview.txt lists each rule that is built so under "Rules that lose a part".
//   The page can ask this beside another question, and one answer then settles the two.
// - The model can leave out words of a row beside its quotation marks, such as "and not". Such a rule can mean the opposite, and a new question
//   does not help. So a referral is built, and each other rule is left out. A group that builds all its rules is then decided one by one, and
//   its other rules are built.
// first takes the first answer each time, and adds no question. The first live run had this policy. The question for an amount is as above.

export type PolicyName = "careful" | "first";
// from: the text that gives the question. toggles: the boxes to press, so that the form has the right rules.
export type WrittenByRun = { from: string; question: string; textAt: number; typeAt: number; placeAt: number; place: string; toggles: number[] };
export type TestWording = { identifier: string; fields: { at: number; value: string }[]; textAt: number };
// opens: the press only opens a part of the page, so it is no choice. adds: the press starts a reading.
// losesPart: the rule is built, and it tests one limit on each answer alone.
export type Move = { decision: PageDecision; words: string; opens?: true; adds?: true; losesPart?: true; choose?: { at: number; value: string }; wording?: TestWording; write?: WrittenByRun; entries?: string[]; press?: { index: number; name: string } };

export const TEST_WORDING = "TEST WORDING of the start-to-end run. Not an insurance wording.";
const NO_WORDING_GROUP = "no-wording";
const START = "start";
const FACT_GROUP = "missing-fact";
// A rule that only the underwriter or a step decides gets no question.
const CAN_WRITE = /^(missing-|partly-tested)/;

const NO_ANSWER = /^(Type or paste|Use this wording|Change the wording|Remove the wording|Add (a|one) question|Add (it|the question) and read|Undo|Divide|Join|Take it out|Read this text again|Go to|Ask again|Ask Assist again|Put .+ back$)/;
// A decision with an answer has these buttons too, so an error does not name them.
const NO_CHOICE = /^(Go to|Ask again|Ask Assist again|Undo|Put .+ back$)/;
const BUILD = /^(Accept|Build|Each one alone|I read this text|Continue|Keep)/;
const ADD = /^Add (the question|it) and read /;
const IN_PART = /build it (without that part|for each answer alone)|^Accept the number, for each answer alone|^(Refer|Decline) each case with these answers/i;

// The words of a question for an amount that is not known yet.
const AHEAD = /\b(estimate[sd]?|expected|forecast(ed)?|projected|anticipated|predicted|budgeted|coming|next|future|ahead)\b/i;
const AMOUNT_GROUP = "amount:";
const AMOUNT_LIST = /^Question for the amount\b/;
const USE_QUESTION = /^Use “(.+)” for (all|\d+ of the \d+)(:|$)/;

const LEFT_WORDS = "The model left out these words of the row";
const losesWords = ({ fact }: PageRule) => fact.includes(LEFT_WORDS);
// The groups whose first answer builds each rule.
const BUILT_GROUP = /^(remark|exception|default)/;

// The question about one limit for two answers, and the same when the text is clear about the total.
const ONE_LIMIT = "The text gives one limit for these answers";
const LOST_TOTAL = "SchemeServe cannot add these answers in a rule";
const EACH_ALONE = /^(Each one alone|Accept the number, for each answer alone)/;
// "Together with" joins two facts, and "sum insured" is no sum of two answers.
const SUM = /\b(total(s|led|ling)?|together(?!\s+with\b)|altogether|combined|aggregated?|cumulative|added|adds?\s+up|sum\s+of)\b/i;

// The answer to a question about bands that chooses no price. It can be for one type of quote only.
export const REFER_COVER = /^Refer each (case|adjustment|renewal) with this cover$/;

const answersOf = (buttons: readonly PageButton[]) => buttons.filter(({ name, isToggle }) => !isToggle && !NO_ANSWER.test(name));
const pressOf = (decision: PageDecision, button: PageButton | undefined): Move | undefined => button && { decision, words: button.name, press: { index: button.index, name: button.name } };

// What the run did before, for the careful policy. accepted: the questions that were in the build before the reading. asked: the decisions
// that added a question. askedTexts: the titles of the groups that did. wordings: the identifiers with a test wording. written: the questions
// that the run wrote, each with the text that gave it. problem: why the build did not take it.
// repeats: the suggested questions that the run did not add, because the build asks for the same fact.
export type Memory = { accepted: string[]; asked: Set<string>; askedTexts: string[]; wordings: string[]; written: { from: string; question: string; problem?: string }[]; repeats: string[] };
export const newMemory = (): Memory => ({ accepted: [], asked: new Set(), askedTexts: [], wordings: [], written: [], repeats: [] });
export const memoryKey = ({ kind, key }: Pick<PageDecision, "kind" | "key">) => `${kind} ${key}`;

// A Yes/No question that asks for the fact in a text, with no word about the decision.
export function questionFrom(text: string): string {
  const whole = text.replace(/^[\s*•-]+/, "").replace(/[\s.;:,]+$/, "");
  const rest = whole
    .replace(/^((we|please|always|must|will|should)\s+)*(decline|refuse|reject|refer|(do|does|can|will)\s*not\s+(accept|cover|insure|quote))s?\b[\s:]*(to (an? |the )?underwriters?\b[\s:]*)?/i, "")
    .replace(/^(if|when|where|any|all|each)\s+/i, "");
  return `Is this true for the case: ${rest === "" || /^(unless|except|but|for|by)\b/i.test(rest) ? whole : rest}?`;
}

// Fills in the form for a new question, for the first decline that gave none, or with isEach for the first rule of each kind. The group shows its rules also with a closed form.
function writeMove(decision: PageDecision, { written }: Memory, open: () => Move | undefined, isEach = false): Move | undefined {
  const rules = (decision.rules ?? []).filter(({ isDecided }) => !isDecided);
  const first = rules.find(({ does, quote }) => (isEach || does === "declines") && !written.some(({ from }) => from === quote));
  if (first === undefined) return undefined;
  const { form } = decision;
  if (form === undefined) return open();
  const place = form.places.find((one) => one.startsWith("page:")) ?? form.places[0];
  if (place === undefined) return undefined;
  const isOwn = (rule: PageRule) => rule === first || (rule.does !== "other" && first.fact !== "" && rule.fact === first.fact);
  const question = questionFrom(first.quote);
  const toggles = rules.flatMap((rule) => (rule.check !== undefined && rule.check.isOn !== isOwn(rule) ? [rule.check.at] : []));
  return { decision, words: `Write a question: ${question}`, entries: rules.filter(isOwn).map(({ quote }) => quote), write: { from: first.quote, question, textAt: form.textAt, typeAt: form.typeAt, placeAt: form.placeAt, place, toggles } };
}

// The narrow rule has each question of the wide one, and one more. The page has the questions in quotes.
function narrowSide(sides: NonNullable<PageDecision["sides"]>) {
  const asks = ({ button }: { button: string }) => new Set(button.match(/“[^”]*”/g) ?? []);
  return [...sides].sort((a, b) => asks(b).size - asks(a).size || b.button.length - a.button.length)[0];
}

// The question for an amount that fits two or more questions, for a group or for one rule. "wait": the rules have different questions now, or
// the page does not show the one that the rule has.
function amountMove(decision: PageDecision, open: () => Move | undefined): Move | "wait" | undefined {
  const { kind, key, buttons, list, rules = [] } = decision;
  const isList = kind === "item" && list !== null && AMOUNT_LIST.test(list.name);
  if (!isList && !(kind === "group" && key.startsWith(AMOUNT_GROUP))) return undefined;
  const options: { text: string; move: Move }[] = isList
    ? list.values.map((value, index) => ({ text: list.texts?.[index] ?? value, move: { decision, words: `${list.name.split(":")[0]}: ${list.texts?.[index] ?? value}`, choose: { at: list.at, value } } }))
    : buttons.flatMap((button) => {
        const text = USE_QUESTION.exec(button.name)?.[1];
        return text === undefined || button.isOff ? [] : [{ text, move: pressOf(decision, button)! }];
      });
  const own = rules.filter(({ isDecided }) => !isDecided);
  const ahead = options.filter(({ text }) => AHEAD.test(text));
  // The name of a rule has its questions in quotes.
  const now = options.filter(({ text }) => own.some(({ name }) => name.includes(`“${text}”`)));
  const isShown = own.length > 0 && own.every(({ name }) => options.some(({ text }) => name.includes(`“${text}”`)));
  const chosen = ahead.length === 1 ? ahead[0] : isShown && now.length === 1 ? now[0] : undefined;
  if (chosen === undefined) return isList ? "wait" : (open() ?? "wait");
  const kept = ahead.length === 1 ? [] : ["Not one question alone is an estimate or for the coming period, so the rule keeps its question."];
  return { ...chosen.move, entries: [...options.map((one) => `${one === chosen ? "Chosen" : "Possible"}: “${one.text}”`), ...kept, ...own.map(({ name, quote }) => `Rule: ${name} <- “${quote}”`)] };
}

// The move of the careful policy, "wait" for a group whose rules are open one by one, or undefined when the first answer is right.
function carefulMove(decision: PageDecision, memory: Memory): Move | "wait" | undefined {
  const { accepted, asked, askedTexts, wordings, written, repeats } = memory;
  const { kind, buttons, text, question, sides = [] } = decision;
  const opening = (name: RegExp): Move | undefined => {
    const move = pressOf(decision, buttons.find((one) => one.isToggle && !one.isOpen && !one.isOff && name.test(one.name)));
    return move && { ...move, opens: true };
  };
  // Before each other answer, because a question for the rule does not give the words back.
  if (kind === "item" && decision.rules?.some(losesWords)) {
    const lost = pressOf(decision, buttons.find(({ name, isOff }) => !isOff && (text.startsWith("Refers ") ? BUILD.test(name) : name.startsWith("Leave out"))));
    if (lost !== undefined) return lost;
  }
  // An open group has its rules in items of their own, so it has no lines for them.
  if (kind === "group" && BUILT_GROUP.test(decision.key) && (buttons.some(({ isToggle, isOpen }) => isToggle && isOpen) || decision.rules?.some((rule) => !rule.isDecided && losesWords(rule)))) return opening(/^Decide each rule/) ?? "wait";
  const eachRow = kind === "item" ? pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Build it for each row"))) : undefined;
  if (eachRow !== undefined) return eachRow;
  // The title of a group has its question.
  const inBuild = [...accepted, ...written.map((one) => one.question)];
  const isRepeat = repeats.some((one) => (kind === "group" ? text.includes(one) : question === one));
  const isNew = !isRepeat && !asked.has(memoryKey(decision)) && (kind === "group" ? !inBuild.some((one) => text.includes(one)) : question !== null && !inBuild.includes(question) && !askedTexts.some((one) => one.includes(question)));
  const add = isNew ? pressOf(decision, buttons.find((one) => ADD.test(one.name) && !one.isOff)) : undefined;
  if (add !== undefined) return { ...add, adds: true };
  if (kind === "group" && decision.key === FACT_GROUP) {
    const write = writeMove(decision, memory, () => opening(/^Add one question for these rules/));
    if (write !== undefined) return write;
  }
  if (kind === "group" && buttons.some(({ name }) => /^Build .* as they are\b/.test(name))) return opening(/^Decide each rule/) ?? "wait";
  const keeps = (action: string) => buttons.find(({ name, isOff }) => !isOff && name.startsWith(`Keep: ${action} `));
  if (kind === "pair" && keeps("Refers") !== undefined && keeps("Declines") !== undefined) return pressOf(decision, keeps("Declines"));
  if (kind === "pair" && text.includes("their limits are different")) return pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Keep the two rules")));
  if (kind === "pair" && text.includes("one of them applies to more cases")) {
    const narrow = narrowSide(sides);
    const keep = pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name === narrow?.button));
    return keep && { ...keep, entries: sides.map((side) => `${side === narrow ? "Kept" : "Not kept"}: ${side.quotes}`) };
  }
  if (kind === "group" && decision.key === NO_WORDING_GROUP) return opening(/^Decide each rule/) ?? "wait";
  if (kind !== "item" || (decision.group !== undefined && BUILT_GROUP.test(decision.group))) return undefined;
  const isOneLimit = text.includes(ONE_LIMIT);
  const isTotal = isOneLimit && SUM.test(decision.quotes ?? "");
  const eachAlone = isOneLimit ? pressOf(decision, buttons.find(({ name, isOff }) => !isOff && EACH_ALONE.test(name))) : undefined;
  if (eachAlone !== undefined && !isTotal) return eachAlone;
  const addForm = opening(/^(Add a question|Their total: add a question)/);
  if (addForm !== undefined) return addForm;
  const write = !isRepeat && decision.form !== undefined && (decision.group === undefined || CAN_WRITE.test(decision.group)) ? writeMove(decision, memory, () => undefined, isTotal) : undefined;
  if (write !== undefined) return write;
  const isInPart = eachAlone !== undefined || buttons.some(({ name }) => IN_PART.test(name));
  if (isInPart && !text.startsWith("Refers ")) return pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Leave out")));
  // An endorsement of the specification comes first, for a text that names none, but not when the page says that no one matches.
  if (decision.matchesNone !== true && (decision.list?.values.length ?? 0) > 0) return undefined;
  const openForm = opening(/^Type or paste the wording/);
  if (openForm !== undefined || decision.wording === undefined) return openForm;
  const { identifier, title, textAt } = decision.wording;
  const save = pressOf(decision, buttons.find(({ name, isOff }) => !isOff && name.startsWith("Use this wording")));
  // A name that is too long is no identifier, so its field is empty.
  const name = identifier.value || `TEST-${wordings.length + 1}`;
  return save && { ...save, words: `Type a test wording: ${name}`, wording: { identifier: name, fields: [{ at: identifier.at, value: name }, { at: title.at, value: title.value || name }], textAt } };
}

// The items of a group that a person must look at before the group goes out: a rule that declines, and that one more question can solve.
function declinesToAsk(decisions: readonly PageDecision[], memory: Memory): PageDecision[] {
  return decisions.filter((one) => {
    if (one.kind !== "item" || one.group === undefined || !(one.text.startsWith("Declines ") || one.rules?.some(({ does }) => does === "declines"))) return false;
    const move = carefulMove(one, memory);
    return move !== undefined && move !== "wait" && (move.adds === true || move.write !== undefined || (move.opens === true && /^(Add a question|Their total)/.test(move.words)));
  });
}
const leavesGroupOut = ({ kind, buttons }: PageDecision) => kind === "group" && (answersOf(buttons).find(({ isOff }) => !isOff)?.name.startsWith("Leave ") ?? false);

// One answer builds the rule, and settles the question about the limit too. So the rule is then in the list of the rules that lose a part.
function moveFor(decision: PageDecision, policy: PolicyName, memory: Memory): Move | undefined {
  const move = answerFor(decision, policy, memory);
  const isBuilt = decision.kind === "item" && move?.press !== undefined && move.opens !== true && move.adds !== true && move.wording === undefined && !move.words.startsWith("Leave ");
  const [rule] = decision.rules ?? [];
  // A rule that goes out has its words in the choices of the run.
  if (move?.press !== undefined && decision.kind === "item" && policy === "careful" && rule !== undefined && losesWords(rule) && (isBuilt || move.words.startsWith("Leave ")))
    return { ...move, ...(isBuilt ? { losesPart: true as const } : {}), entries: [`${rule.name} <- ${decision.quotes ?? `“${rule.quote}”`} (${rule.fact})`] };
  if (move === undefined || !isBuilt || !(decision.text.includes(ONE_LIMIT) || decision.text.includes(LOST_TOTAL))) return move;
  return { ...move, losesPart: true, entries: [`${decision.rules?.[0]?.name ?? decision.text} <- ${decision.quotes ?? ""}`] };
}

function answerFor(decision: PageDecision, policy: PolicyName, memory: Memory): Move | undefined {
  const { kind, list } = decision;
  const each = decision.buttons.find(({ name, isToggle, isOpen, isOff }) => isToggle && !isOpen && !isOff && name.startsWith("Decide each rule"));
  const amount = amountMove(decision, () => each && { ...pressOf(decision, each)!, opens: true });
  if (amount !== undefined) return amount === "wait" ? undefined : amount;
  const referCover = decision.buttons.find(({ name, isOff }) => REFER_COVER.test(name) && !isOff);
  if (referCover !== undefined) return { ...pressOf(decision, referCover)!, losesPart: true };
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

// The buttons of the decisions that get no answer, each with its decision, for the error of a run that stops. Undefined: there are none.
export function unknownButtons(decisions: readonly PageDecision[], policy: PolicyName, memory: Memory): string | undefined {
  const names = decisions.flatMap((decision) =>
    decision.buttons.some(({ name }) => /^Ask again/.test(name)) || nextMove([decision], policy, memory) !== undefined
      ? []
      : decision.buttons.filter(({ name, isToggle, isOff }) => !isToggle && !isOff && !NO_CHOICE.test(name)).map(({ name }) => `"${name}" for "${decision.text}"`),
  );
  return names.length === 0 ? undefined : `The script does not know these buttons: ${names.join(", ")}.`;
}

// The next suggested question to accept. After each one, the page says which other ones can now be the same.
// repeats: the suggestions that stay out. Two suggestions can have the same words, so each one counts for one suggestion.
export function nextSuggestion(suggestions: readonly PageSuggestion[], repeats: readonly string[] = []): PageSuggestion | undefined {
  const left = [...repeats];
  return suggestions.find(({ text, button }) => {
    const at = left.indexOf(text);
    if (at !== -1) left.splice(at, 1);
    return at === -1 && !button.isOff;
  });
}

// The one dialog that the script can answer, before a suggested question that can repeat a question of the build.
export const USE_BUILD = "Use the question of the build";
const REPEAT = /^The build asks "(.+)"\. Does its answer give this fact\?$/;
export const repeatOf = (dialog: PageDialog): { asks: string; button: PageButton } | undefined => {
  const [asks, button] = [REPEAT.exec(dialog.title)?.[1], dialog.buttons.find(({ name }) => name === USE_BUILD)];
  return asks === undefined || button === undefined ? undefined : { asks, button };
};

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
