import { isClosedNoPage, isClosedPart, readOpened } from "./closed-lists";
import type { SpecCore } from "./core";
import type { OpenPoint, PageState, PageSuggestion, PageSwitch } from "./page-state";
import { memoryKey, nextMapping, nextMove, nextSuggestion, TEST_WORDING, type Memory, type Move, type PolicyName, unknownButtons, REFER_COVER, repeatOf, USE_BUILD } from "./policy";
import { recordCounts, ruleLines } from "./records";

// The steps of the start-to-end run of "Build from a specification". Each step uses only the page, so a unit test runs the same steps on
// the app in jsdom, with a fake model. To add a step, put it in STEPS.
// The words of the page are written here again, because Playwright cannot load the modules of the UI. The unit test finds a change of them.

export type Screen = {
  open(): Promise<void>;
  read(): Promise<PageState>;
  // The page can change between a read and a press. So a press by place also checks the name, and throws when it is another button.
  press(button: { index: number; name: string }): Promise<void>;
  // choose gives a value to a list, fillAt to a field, and toggle presses a switch, by its place in the document.
  choose(at: number, value: string): Promise<void>;
  toggle(at: number): Promise<void>;
  fillAt(at: number, value: string): Promise<void>;
  // The same for a text of more than one line.
  writeAt(at: number, value: string): Promise<void>;
  fill(label: string, value: string): Promise<void>;
  has(label: string): Promise<boolean>;
  attach(label: string, path: string): Promise<void>;
};

export type StepContext = {
  screen: Screen;
  file: string;
  core: SpecCore;
  credentials: { username: string; password: string; accountId: number };
  // A number that changes at each sign of the model.
  signs: () => number;
  policy: PolicyName;
  memory: Memory;
  // Throws when a request had no place to go. Each look at the page calls it.
  check: () => void;
  note: (name: string, value: unknown) => void;
  // A picture in the middle of a step.
  picture: (name: string) => Promise<void>;
  save: (name: string, text: string) => void;
  now: () => number;
  pause: (ms: number) => Promise<void>;
  // How long the page and the model can give no sign before a wait fails.
  quietMs: number;
};
// showsResult: the page of the step shows the result of the build, so a run that stops there still gives it.
export type Step = { name: string; showsResult?: true; run: (context: StepContext) => Promise<void> };

export const POLL_MS = 1000;
export const QUIET_MS = 6 * 60_000;
// A press that needs no call shows its effect fast.
const SHORT_MS = 30_000;
const MOST_GO_ON = 2;
const MOST_MOVES = 1000;
const MOVES_EACH = 3;

// The clock of a running call changes each second, so it is no sign of progress.
const withoutClock = (text: string) => text.replace(/\d+:\d\d(:\d\d)?/g, "").replace(/\b\d+ (seconds?|minutes?|hours?|s|min)\b/g, "");
const buttonOf = (state: PageState, name: string | RegExp) => state.buttons.filter((one) => (typeof name === "string" ? one.name === name : name.test(one.name))).sort((a, b) => Number(a.isOff) - Number(b.isOff))[0];
const canPress = (state: PageState, name: string | RegExp) => buttonOf(state, name)?.isOff === false;

// Looks at the page until isDone. It has no limit for the full time: it fails when nothing changes for quietMs.
// A dialog covers the page, so each later step would wait for nothing.
function stopAtDialog({ dialog }: PageState): void {
  if (dialog != null) throw new Error(`The page asks a question that the script does not know: "${dialog.title}" The buttons are: ${dialog.buttons.map(({ name }) => `"${name}"`).join(", ")}.`);
}

// Reads the page, and stops at a dialog.
async function look({ screen, memory }: StepContext): Promise<PageState> {
  const state = await screen.read();
  stopAtDialog(state);
  memory.last = state;
  return state;
}

async function waitFor(context: StepContext, what: string, isDone: (state: PageState) => boolean, quietMs = context.quietMs): Promise<PageState> {
  const { signs, check, now, pause } = context;
  let [last, since] = ["", now()];
  for (;;) {
    check();
    const state = await look(context);
    if (isDone(state)) return state;
    const sign = `${signs()} ${withoutClock(state.text)}`;
    if (sign !== last) [last, since] = [sign, now()];
    else if (now() - since > quietMs) throw new Error(`Nothing changed for ${Math.round(quietMs / 1000)} seconds. The run waited for: ${what}.`);
    await pause(POLL_MS);
  }
}

async function press(context: StepContext, name: string | RegExp): Promise<void> {
  const state = await waitFor(context, `the button ${String(name)}`, (page) => canPress(page, name), SHORT_MS);
  await context.screen.press(buttonOf(state, name)!);
}

// Waits for the end of a job of the page, and goes on with it when some calls failed.
// canBePart: a job that is not complete is no failure of the run.
async function finish(context: StepContext, { stop, goOn, isDone, canBePart = false }: { stop: string | RegExp; goOn: string; isDone: (state: PageState) => boolean; canBePart?: boolean }): Promise<PageState> {
  for (let times = 0; ; times += 1) {
    const state = await waitFor(context, `the end of the job with the button "${String(stop)}"`, (page) => buttonOf(page, stop) === undefined && (isDone(page) || canPress(page, goOn)));
    context.note("times that the run pressed go on", times);
    if (!canPress(state, goOn)) return state;
    if (times === MOST_GO_ON && canBePart) return state;
    if (times === MOST_GO_ON) throw new Error(`The job is not complete after "${goOn}" ${MOST_GO_ON} times.`);
    await press(context, goOn);
    await waitFor(context, "the start of the job", (page) => buttonOf(page, stop) !== undefined || !canPress(page, goOn), SHORT_MS);
  }
}

// The note of the points that a person still sees as open or missing.
export const STILL_OPEN = "still open";
// The note of the parts of the specification that the build does not have.
export const LEFT_OUT = "left out";
// The note of the endorsements whose wording the run typed.
export const TEST_WORDINGS = "endorsements with a test wording";
// The note of the options that a rate table does not name. Each one refers by default, and the run changes none.
export const NO_RATE_OPTIONS = "options that the table does not name";
// The note of the questions that a rule or a price uses and that the page leaves optional. The run changes no switch.
export const STAY_OPTIONAL = "questions that stay optional";
export const EXAMPLES = "prices of the example cases";
// The note about the check of the rules against the whole specification, in the words of the page.
export const OPPOSITE_CHECK = "check of the rules against the whole specification";
const pointsOf = (place: string, texts: readonly string[]) => texts.map((text) => ({ place, text }));

const count = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].reduce((sum, match) => sum + Number(match[1]), 0);

// The button of a call. During the build it is "Stop build".
const STOP = /^Stop( build)?$/;

const signIn: Step = {
  name: "sign in",
  run: async (context) => {
    const { screen, credentials } = context;
    await screen.open();
    await press(context, "DEV");
    await screen.fill("User name", credentials.username);
    await screen.fill("Password", credentials.password);
    await screen.fill("Account id", String(credentials.accountId));
    await press(context, "Sign in to dev");
    await waitFor(context, "the start page", (page) => canPress(page, /^Build from a source/), SHORT_MS);
  },
};

const chooseFile: Step = {
  name: "choose the specification",
  run: async (context) => {
    await press(context, /^Build from a source/);
    await context.screen.attach("Source specification", context.file);
    await waitFor(context, "the button for the page plan", (page) => canPress(page, "Make the page plan"));
  },
};

const makePlan: Step = {
  name: "make the page plan",
  run: async (context) => {
    await press(context, "Make the page plan");
    const state = await waitFor(context, "the page plan", (page) => buttonOf(page, STOP) === undefined && (canPress(page, "Confirm the plan and build") || canPress(page, "Make the plan again") || canPress(page, "Make the page plan")));
    if (!canPress(state, "Confirm the plan and build")) throw new Error("Assist has no page plan that it can use. The text of the page gives the reason.");
    context.note("sections", state.size);
    // With no heading in the text, the model finds the sections first, in the same job.
    const byModel = state.text.includes("The model found the places where a new subject starts");
    const byCode = state.text.includes("the model gave no sections that Assist can use");
    context.note("how Assist made the sections", byModel ? "The text has no headings, so the model found the sections." : byCode ? "The text has no headings, and the model gave no sections, so Assist cut the text at paragraphs." : "Assist used the text as it is.");
    context.note(LEFT_OUT, pointsOf("Sections with no question", (await readOpened(context.screen, isClosedNoPage)).onNoPage));
  },
};

const buildPages: Step = {
  name: "build the pages",
  run: async (context) => {
    await press(context, "Confirm the plan and build");
    const isDone = ({ text }: PageState) => text.includes("The build ended.");
    let state = await finish(context, { stop: STOP, goOn: "Go on with the build", isDone: (page) => isDone(page) || page.text.includes("The build is not complete.") });
    // A section with no question blocks the import until it has a reason.
    const titles: string[] = [];
    while (state.leftSections.length > 0) {
      const [first] = state.leftSections as [PageState["leftSections"][number]];
      const { title } = first;
      if (titles.includes(title)) throw new Error(`The section "${title}" still asks for a reason.`);
      titles.push(title);
      const formOf = (page: PageState) => page.leftSections.find((one) => one.title === title && one.fieldAt !== null);
      if (formOf(state) === undefined) await context.screen.press(first.button);
      const { fieldAt, button } = formOf(await waitFor(context, `the form for the reason of "${title}"`, (page) => formOf(page) !== undefined, SHORT_MS))!;
      await context.screen.fillAt(fieldAt!, "The start-to-end run leaves it out.");
      await context.screen.press(button);
      state = await waitFor(context, `the reason of "${title}"`, (page) => !page.leftSections.some((one) => one.title === title), SHORT_MS);
    }
    context.note("sections that the run left out", titles);
    context.note(LEFT_OUT, pointsOf("Sections with no question", titles));
    if (!isDone(state)) throw new Error("The build did not end.");
  },
};

// Both questions are in the build before the answer too, so this takes nothing out.
const keepPairs: Step = {
  name: "keep the questions that can be the same",
  run: async (context) => {
    const { pairs, keepAllPairs } = await look(context);
    const open = pairs.filter(({ isOpen }) => isOpen);
    if (open.length === 0) return;
    const button = keepAllPairs ?? (open.length === 1 ? open[0]!.keepBoth : null);
    if (button === null) throw new Error(`The script finds no button that keeps both questions for: ${open.map(({ text }) => text).join(" / ")}`);
    await press(context, button.name);
    await waitFor(context, "the answer for each question that two sections built", (page) => !page.pairs.some(({ isOpen }) => isOpen), SHORT_MS);
    context.note("choices", open.map(({ text, words }): Choice => ({ kind: "pair", decision: text, choice: button.name, entries: words })));
  },
};

// Only for the careful policy. The questions are then in the build before the rules are read, so Assist reads each text one time.
const acceptQuestions: Step = {
  name: "accept the suggested questions",
  run: async (context) => {
    const { accepted, repeats } = context.memory;
    const choices: Choice[] = [];
    context.note("accepted questions", accepted);
    context.note("choices", choices);
    for (;;) {
      context.check();
      const { suggestions } = await look(context);
      const next = nextSuggestion(suggestions, repeats);
      if (next === undefined) {
        context.note("questions that can repeat another one", [...repeats]);
        context.note(LEFT_OUT, pointsOf("Suggested questions that can repeat another one", repeats));
        return;
      }
      if (accepted.includes(next.text) || accepted.length > MOST_MOVES) throw new Error(`The accept has no effect: "${next.text}".`);
      await context.screen.press(next.button);
      const repeat = await answerRepeat(context, [next]);
      if (repeat !== undefined) {
        repeats.push(next.text);
        choices.push(repeat);
        continue;
      }
      accepted.push(next.text);
      // The page says that the two can be the same, but it asks nothing.
      if (next.asks !== null) choices.push({ kind: "question", decision: `The page says that "${next.text}" can repeat "${next.asks}".`, choice: "Accept", entries: [`Section: ${next.sections.map((title) => `"${title}"`).join(", ")}`] });
    }
  },
};

const RULES_JOB = { stop: "Stop the reading", goOn: "Go on with the reading" };

// After a reading, Assist can ask for the questions that the rules still need, with one more call. The buttons that add a question are off until its end.
async function settle(context: StepContext): Promise<void> {
  await context.pause(POLL_MS);
  // Then it compares the rules with the whole specification, and a rule can open again. That call has no button.
  const { oppositeCheck } = await waitFor(context, "the end of each call", (page) => buttonOf(page, STOP) === undefined && buttonOf(page, RULES_JOB.stop) === undefined && !(page.oppositeCheck ?? "").startsWith("Assist now compares"));
  if (oppositeCheck !== null) context.note(OPPOSITE_CHECK, oppositeCheck);
}

const readRules: Step = {
  name: "read the rules",
  run: async (context) => {
    await press(context, "Read the rules");
    // The counts show from the start, so the end is the status with no more texts to read.
    const { text } = await finish(context, { ...RULES_JOB, isDone: (page) => /\bdecisions? (is|are) open\.|No decision is open\b/.test(page.text) });
    // The policy leaves out such a text later, so the report must name it.
    context.note("texts that Assist did not read", count(text, /Assist did not read (\d+) texts?\./g));
    await settle(context);
  },
};

// Gives another choice when the page asks about the question that the move adds. The question then stays out, and Assist reads the text again
// with the question of the build.
async function makeMove(context: StepContext, { decision, choose, wording, write, press: button, adds, entries }: Move, suggestions: readonly PageSuggestion[] = []): Promise<Choice | undefined> {
  const { screen, pause, memory } = context;
  if (write !== undefined) {
    memory.written.push({ from: write.from, question: write.question });
    for (const at of write.toggles) await screen.toggle(at);
    await screen.fillAt(write.textAt, write.question);
    await screen.choose(write.typeAt, "YesNo");
    await screen.choose(write.placeAt, write.place);
    const formOf = ({ decisions }: PageState) => decisions.find((one) => memoryKey(one) === memoryKey(decision))?.form;
    // The type changes the form, so the place of the button comes from a new look.
    await screen.press(formOf(await waitFor(context, "the button of the new question", (page) => formOf(page)?.send.isOff === false, SHORT_MS))!.send);
    const problem = formOf(await screen.read())?.problem ?? "";
    if (problem !== "") {
      memory.written.at(-1)!.problem = problem;
      return undefined;
    }
  }
  if (choose !== undefined) await screen.choose(choose.at, choose.value);
  if (wording !== undefined) {
    for (const { at, value } of wording.fields) await screen.fillAt(at, value);
    await screen.writeAt(wording.textAt, TEST_WORDING);
    if (!memory.wordings.includes(wording.identifier)) memory.wordings.push(wording.identifier);
  }
  if (button !== undefined) await screen.press(button);
  if (adds !== true && write === undefined) return undefined;
  const repeat = await answerRepeat(context, suggestions);
  // A question that the run wrote has the texts of its own rules.
  const quotes = write !== undefined && entries !== undefined ? entries : (decision.rules ?? []).filter(({ isDecided }) => !isDecided).map(({ quote }) => quote);
  if (repeat !== undefined) {
    if (write !== undefined) memory.written.pop();
    memory.readAgain.push(...quotes);
  }
  if (adds === true) {
    memory.asked.add(memoryKey(decision));
    if (decision.kind === "group") memory.askedTexts.push(decision.text);
  }
  // The new question goes in the build first, and the reading starts after it.
  await pause(POLL_MS);
  await finish(context, { ...RULES_JOB, isDone: () => true });
  await settle(context);
  return repeat && { ...repeat, entries: [...repeat.entries!, `For: ${decision.text}`, ...readingLines(await look(context), quotes)] };
}

// What the reading with the question of the build gave for each text.
export function readingLines({ decisions, builtRules }: Pick<PageState, "decisions" | "builtRules">, quotes: readonly string[]): string[] {
  const open = decisions.flatMap(({ rules = [] }) => rules.filter(({ isDecided }) => !isDecided));
  return [...new Set(quotes)].map((quote) => {
    const own = open.filter((rule) => rule.quote.includes(quote) || quote.includes(rule.quote));
    const stays = own.find(({ isStillUntested }) => isStillUntested);
    if (stays !== undefined) return `Read again, and it stays open: ${stays.name}. ${stays.fact === "" ? "The page gives no reason." : `The reason: ${stays.fact}`}`;
    if (own[0] !== undefined) return `Read again, and it has another open decision: ${own[0].name}`;
    const built = builtRules.find(({ quotes: words }) => words.includes(quote));
    return built === undefined ? `Read again, and the page does not show its rule: “${quote}”` : `Read again, and built: ${built.name}`;
  });
}

// entries: each text that the choice is for, when one question has a list of them.
// covers: what the page then shows as referred, when the choice removes a price of a cover: the cover, or its cells for one type of quote.
export type Choice = { kind: string; decision: string; choice: string; losesPart?: true; disagrees?: true; entries?: string[]; covers?: string[] };
const leavesOut = ({ choice, losesPart }: Choice) => losesPart === true || (!choice.startsWith("Use “") && /^Leave |without/i.test(choice.split(":")[0]!));
const choicePoints = (place: string, moves: readonly Choice[]) => pointsOf(place, moves.filter(leavesOut).flatMap(({ decision, choice, entries = [decision] }) => entries.map((one) => `${one} (${choice.split(":")[0]})`)));

// A line about a cover with no price starts with its name.
const coverOf = (line: string) => line.split(": ")[0]!;
const REFERS = /\brefers (to an underwriter|a case)/;

// Answers the dialog about a new question that can repeat a question of the build. Undefined: the page did not ask. suggestions: the ones of
// the page before the press, because the dialog hides the rest of the page.
async function answerRepeat(context: StepContext, suggestions: readonly PageSuggestion[]): Promise<Choice | undefined> {
  const state = await context.screen.read();
  const repeat = state.dialog === null ? undefined : repeatOf(state.dialog);
  if (repeat === undefined) {
    stopAtDialog(state);
    return undefined;
  }
  await context.screen.press(repeat.button);
  await waitFor(context, "the end of the dialog", () => true, SHORT_MS);
  const sections = suggestions.find(({ text }) => text === repeat.adds)?.sections.map((title) => `"${title}"`).join(", ") || "not known, because the page has no suggestion with this text";
  return { kind: "question", decision: state.dialog!.title, choice: USE_BUILD, entries: [`Not added: "${repeat.adds}"`, `The build asks: "${repeat.asks}"`, `Section: ${sections}`] };
}

// Makes each choice of the policy until no open decision is left. more puts other decisions on the page, and gives false when there are none.
async function makeAll(context: StepContext, decisionsOf: (state: PageState) => PageState["decisions"], more: (state: PageState) => Promise<boolean>): Promise<Choice[]> {
  const moves: Choice[] = [];
  const seen = new Map<string, number>();
  const opened: string[] = [];
  context.note("choices", moves);
  for (;;) {
    context.check();
    const state = await look(context);
    const move = nextMove(decisionsOf(state), context.policy, context.memory);
    if (move === undefined) {
      if (!(await more(state))) return moves;
      const next = decisionsOf(await look(context));
      if (nextMove(next, context.policy, context.memory) !== undefined) continue;
      const unknown = unknownButtons(next, context.policy, context.memory);
      throw new Error(`The policy has no choice for: ${next.map(({ text }) => text).join(" / ") || "a decision that the page does not show"}${unknown === undefined ? "" : `. ${unknown}`}`);
    }
    const { kind, key, text } = move.decision;
    const entries = move.entries ?? move.decision.entries;
    const id = `${kind} ${key} ${move.words}`;
    const times = (seen.get(id) ?? 0) + 1;
    seen.set(id, times);
    if (move.opens === true) opened.push(id);
    else moves.push({ kind, decision: text, choice: move.words, ...(move.losesPart === true ? { losesPart: true } : {}), ...(move.disagrees === true ? { disagrees: true } : {}), ...(entries === undefined ? {} : { entries }) });
    if (times > MOVES_EACH || moves.length > MOST_MOVES) throw new Error(`The same choice has no effect: "${move.words}" for "${text}".`);
    const repeat = await makeMove(context, move, state.suggestions);
    if (repeat !== undefined) moves.splice(-1, 1, repeat);
    const type = REFER_COVER.exec(move.words)?.[1];
    if (type !== undefined || move.decision.losesPriceOf !== undefined) {
      // A new policy keeps its price when the choice is for one other type, so only the cells of that type refer.
      const referredIn = ({ noPrice, referCells }: PageState) => (type === "adjustment" || type === "renewal" ? referCells : noPrice.map(coverOf));
      const before = new Set(referredIn(state));
      moves.at(-1)!.covers = referredIn(await look(context)).filter((one) => !before.has(one));
    }
    // A reading can close the forms again, and a new question is no repeat.
    if (move.adds === true || move.write !== undefined) for (const one of opened.splice(0)) seen.delete(one);
  }
}

// The rules that are built and lose a part. A list of questions for an amount is no such rule.
export const choicesOf = (moves: readonly Choice[]) => choicePoints("Rules that lose a part", moves.filter(({ choice }) => !/^(Leave |Question for the amount)/.test(choice)));

const makeChoices: Step = {
  name: "make the choices",
  run: async (context) => {
    const start = await look(context);
    context.note("decisions at the start", count(start.text, /(\d+) decisions? (?:is|are) open\./g));
    // The button puts the open decisions in the list again, also from a list that was closed.
    const moves = await makeAll(
      context,
      ({ decisions }) => decisions,
      async (state) => {
        const canGo = canPress(state, "Go to the first open decision");
        if (canGo) await press(context, "Go to the first open decision");
        return canGo;
      },
    );
    context.note(TEST_WORDINGS, context.memory.wordings);
    context.note("questions that the run wrote", context.memory.written);
    // The last look of the page names each rule that goes out. This note is for a rule that loses a part.
    context.note(LEFT_OUT, choicesOf(moves));
    // A choice can start a call, such as a question that the build then has.
    await waitFor(context, "the end of each call", (page) => buttonOf(page, RULES_JOB.stop) === undefined);
  },
};

// The documents have a default for each part, and no decision blocks the import. So the run changes nothing, and takes the pictures.
const readDocuments: Step = {
  name: "read the documents",
  showsResult: true,
  run: async (context) => {
    let state = await look(context);
    const useDefaults = "Use the defaults of Assist";
    // The button shows only after a change. With no button, the defaults are in use.
    context.note("pressed the defaults of the documents", canPress(state, useDefaults));
    if (canPress(state, useDefaults)) {
      await press(context, useDefaults);
      await press(context, /^Yes, remove /);
    }
    const preview = /^Open the preview of /;
    const names = state.buttons.filter(({ name }) => preview.test(name)).map(({ name }) => name);
    context.note("previews", names);
    for (const name of names) {
      await press(context, name);
      await waitFor(context, "the preview", (page) => buttonOf(page, name) === undefined, SHORT_MS);
      await context.picture(name.replace(preview, "preview of "));
    }
    state = await look(context);
    const lost = state.buttons.find(({ name }) => /^Open the \d+ items? that Assist did not build$/.test(name));
    if (lost !== undefined) await context.screen.press(lost);
    context.note("state of the documents", /\d+ decisions?, \d+ texts? to write, and \d+ match(?:es)? to check\./.exec(state.text)?.[0] ?? "");
  },
};

const RATES_JOB = { stop: "Stop the reading of the rates", goOn: "Go on with the rates" };
const NO_RATES = /so there is nothing to read\. The import creates no rating\./;
const RATES_READ = /Assist read \d+ texts? about rates\.|Assist found no rate that it can use|too large for one call of the model/;

// The page asks this about a question that the rating reads. The hand over answers it (chooseSettings), so it does not block the rating.
export const OPEN_SETTING = /^Choose if a client must answer /;

// Chooses to import with no ratings, and gives the reasons of the rating that blocked the import. With isTry, the switch goes back.
async function leaveOutRating(context: StepContext, isTry = false): Promise<string[]> {
  const { screen } = context;
  const before = await look(context);
  const without = ({ name }: PageSwitch) => name === "Import with no ratings";
  const choice = before.switches.find(without);
  if (before.blocks.length === 0 || choice === undefined) return [];
  await screen.toggle(choice.index);
  const after = await waitFor(context, "the choice to import with no ratings", ({ switches }) => switches.some((one) => without(one) && one.isOn), SHORT_MS);
  const own = before.blocks.filter((text) => !after.blocks.includes(text));
  if (own.length === 0 || isTry) await screen.toggle(after.switches.find(without)!.index);
  return own.filter((text) => !OPEN_SETTING.test(text));
}

// The first example has the best answer to each question, so it is the normal case. The rules of the specification are not in it.
export function exampleLines(examples: PageState["examples"], noPrice: readonly string[]): string[] {
  const [normal] = examples;
  // The page gives such a cover no price, and its example does not say that the case refers.
  const cover = /^One property, (.+) only$/.exec(normal?.name ?? "")?.[1];
  const always = noPrice.filter((line) => line.includes("Each case of this scheme refers") || (line.startsWith(`${cover}: `) && REFERS.test(line)));
  // With no cover that has a price, the page makes no example.
  if (normal === undefined) return [`${always.length > 0 ? "A normal case refers." : "It is not known if a normal case refers."} The page has no example case.`, ...noPrice];
  const refers = always.length > 0 || [normal.price, ...normal.notes].some((text) => text.startsWith("Refers"));
  const isKnown = /^£/.test(normal.price);
  const answer = refers ? "A normal case refers." : isKnown ? "A normal case does not refer because of its price." : "It is not known if a normal case refers, because the page has no price for it.";
  return [`${answer} The normal case is "${normal.name}". A rule of the specification can also refer it.`, ...always, ...examples.map(({ name, price, notes }) => `${name}: ${[price, ...notes].map((text) => text.replace(/\.$/, "")).join(". ")}.`)];
}

const RATING_STEP = "make the rating";
const ratingNotes = ({ ratings, noPrice, notInRating, referCells, noRateOptions, examples }: PageState, moves: readonly Choice[]): Record<string, unknown> => ({
  [EXAMPLES]: exampleLines(examples, noPrice),
  "cells that refer": referCells,
  [NO_RATE_OPTIONS]: noRateOptions,
  "covers with no price": noPrice,
  "decisions of the rating that stay open": ratings.filter(({ buttons }) => !buttons.some(({ name }) => name.startsWith("Ask again"))).map(({ text }) => text),
  [LEFT_OUT]: [...choicePoints("Rating", moves), ...pointsOf("Not in the rating", notInRating)],
});
const pageNotes = ({ openPoints, rulesLeftOut, stayOptional }: PageState): Record<string, unknown> => ({ [STILL_OPEN]: openPoints, [LEFT_OUT]: rulesLeftOut, [STAY_OPTIONAL]: stayOptional });

// The notes of a step that failed after the reading of the rules, with the result that the page shows. The notes of the step itself come first.
export function notesAtStop(step: string, notes: Readonly<Record<string, unknown>>, state: PageState): Record<string, unknown> {
  const [page, rating] = [pageNotes(state), step === RATING_STEP ? ratingNotes(state, (notes.choices as Choice[] | undefined) ?? []) : {}];
  const out = [...((notes[LEFT_OUT] ?? rating[LEFT_OUT] ?? []) as OpenPoint[]), ...(page[LEFT_OUT] as OpenPoint[])];
  return { ...page, ...rating, ...notes, [LEFT_OUT]: out.filter((one, at) => out.findIndex(({ place, text }) => place === one.place && text === one.text) === at) };
}

const makeRatings: Step = {
  name: RATING_STEP,
  showsResult: true,
  run: async (context) => {
    let state = await waitFor(context, "the part for the rating", ({ headings }) => headings.includes("Rating"), SHORT_MS);
    if (NO_RATES.test(state.text)) {
      context.note("rating", "The specification has no rate.");
      return;
    }
    await press(context, "Read the rates");
    await finish(context, { ...RATES_JOB, isDone: ({ text }) => RATES_READ.test(text), canBePart: true });
    const moves = await makeAll(context, ({ ratings }) => ratings, async () => false);
    state = await look(context);
    const { ratings, noPrice, notInRating, referCells } = state;
    for (const [key, value] of Object.entries(ratingNotes(state, moves))) context.note(key, value);
    const problems = await leaveOutRating(context, true);
    context.note("rating", problems.length > 0 ? `The rating blocks the import: ${problems.join(" / ")}` : notInRating.length > 0 ? "The rating does not have each rate." : "The rating has each rate that Assist read.");
    // A run with no rating looks complete, but it proves nothing about the price.
    const advice = "The run stops here, because a run with no rating proves nothing about the price. To test the other parts, use --no-ratings.";
    const refers = (one: string) => noPrice.some((line) => coverOf(line) === one && REFERS.test(line)) || (referCells.includes(one) && !one.includes("no rule refers it"));
    const lost = moves.flatMap(({ decision, choice, covers }) => (covers === undefined || (covers.length > 0 && covers.every(refers)) ? [] : [`"${decision}" The answer "${choice}" removes a price, and the page shows no referral for the cover.`]));
    if (lost.length > 0) throw new Error(`The rating needs a person: ${lost.join(" ")} ${advice}`);
    const unknown = unknownButtons(ratings, context.policy, context.memory);
    if (problems.length === 0 && unknown !== undefined) throw new Error(`${unknown} ${advice}`);
    if (problems.length > 0) throw new Error(`The rating blocks the import: ${problems.join(" / ")}. ${unknown === undefined ? "" : `${unknown} `}${advice}`);
  },
};

// Chooses for each question that not each client must answer. The first choice shows it only when a rule needs it. A price needs the answer in
// each case, so the page then has no such choice, and the question is required. When SchemeServe would refuse each quote with an empty list,
// "Optional" is the only choice. The entries then say what an empty answer does.
export const SETTING = "setting";
async function chooseSettings(context: StepContext): Promise<Choice[]> {
  const made: Choice[] = [];
  for (;;) {
    const open = (await look(context)).settings.find(({ choices }) => !choices.some(({ isOn }) => isOn));
    if (open === undefined) return made;
    const choice = open.choices.find(({ name }) => name.startsWith("Ask it only when it matters")) ?? open.choices.find(({ name }) => name === "Required") ?? (open.choices.length === 1 ? open.choices.find(({ name }) => name === "Optional") : undefined);
    if (choice === undefined) throw new Error(`The script does not know these choices for "${open.text}": ${open.choices.map(({ name }) => `"${name}"`).join(", ")}.`);
    if (made.length > MOST_MOVES || made.filter(({ decision }) => decision === open.text).length >= MOVES_EACH) throw new Error(`The same choice has no effect: "${choice.name}" for "${open.text}".`);
    await context.screen.toggle(choice.index);
    made.push({ kind: SETTING, decision: open.text, choice: choice.name, entries: open.notes });
  }
}

const handOver: Step = {
  name: "hand over",
  showsResult: true,
  run: async (context) => {
    const settings = await chooseSettings(context);
    if (settings.length > 0) context.note("choices", settings);
    await look(context);
    // A closed page or card can have an open point.
    const state = await readOpened(context.screen, isClosedPart);
    context.note("warnings with a question on a page", count(state.text, /The warnings of the specification gave (\d+) questions?/g));
    context.note("reasons that block the import", state.blocks);
    for (const [key, value] of Object.entries(pageNotes(state))) context.note(key, value);
    const again = state.pairs.filter(({ isOpen }) => isOpen).map(({ text }) => text);
    if (again.length > 0) throw new Error(`The page asks again about questions that can be the same: ${again.join(" / ")}`);
    if (state.blocks.length > 0) throw new Error(`The import is blocked: ${state.blocks.join(" / ")}`);
    await press(context, "Import as a new scheme");
    await waitFor(context, "the bundle", ({ headings }) => headings.some((one) => one.startsWith("Bundle of ")));
  },
};

const isPublish = ({ name }: PageSwitch) => name.startsWith("Publish the saved question set");

const mapToDev: Step = {
  name: "map to dev",
  run: async (context) => {
    await press(context, "Map to dev");
    let state = await waitFor(context, "the mapping review", ({ headings }) => headings.some((one) => one.startsWith("Mapping review")));
    // Items that need nothing share one line.
    const shared = /^Show \d+ .+, (Matched|Create|Broken)/;
    for (let times = 0; times < 20 && canPress(state, shared); times += 1) {
      await press(context, shared);
      state = await look(context);
    }
    // The fake SchemeServe takes each category.
    if (await context.screen.has("Category id on dev")) await context.screen.fill("Category id on dev", "4");
    const targets: { item: string; choice: string }[] = [];
    context.note("mappings", targets);
    for (;;) {
      context.check();
      const next = nextMapping((await look(context)).mappings);
      if (next === undefined) break;
      targets.push({ item: next.name, choice: next.words });
      if (targets.length > MOST_MOVES || targets.filter(({ item, choice }) => item === next.name && choice === next.words).length > MOVES_EACH) throw new Error(`The same choice has no effect: "${next.words}" for "${next.name}".`);
      if (next.choose !== undefined) await context.screen.choose(next.choose.at, next.choose.value);
      if (next.toggle !== undefined) await context.screen.toggle(next.toggle);
    }
    await press(context, "Build the proposal");
    // A rating needs the published set, and the switch is then on. With no rating, the person turns it on.
    const publish = (await waitFor(context, "the switch to publish", ({ switches }) => switches.some(isPublish))).switches.find(isPublish)!;
    if (!publish.isOn) await context.screen.toggle(publish.index);
    await waitFor(context, "the step to publish", ({ switches }) => switches.some((one) => isPublish(one) && one.isOn), SHORT_MS);
    await waitFor(context, "the button to confirm", (page) => canPress(page, /^Confirm \d+ steps? on dev$/));
    if (context.core.posts.length > 0) throw new Error("Assist wrote to SchemeServe before the person confirmed.");
  },
};

const confirmImport: Step = {
  name: "confirm the import",
  run: async (context) => {
    await press(context, /^Confirm \d+ steps? on dev$/);
    const state = await waitFor(context, "the result of the import", ({ results }) => results.length > 0);
    context.note("results", state.results);
    context.note("reads that differ", state.differs);
    context.note(STILL_OPEN, [...state.openPoints, ...state.differs.map((text) => ({ place: "Read-back", text }))]);
    context.save("rules.txt", `${ruleLines(context.core.posts).join("\n")}\n`);
    context.note("published question sets", context.core.published());
    context.note("records", recordCounts(context.core.posts, context.core.documents()));
    for (const { name, text } of context.core.documents()) context.save(`document-${name.replace(/[^\w-]+/g, "-")}.html`, text);
    // The notes and the files stay, and the run fails. The fake SchemeServe takes each correct write, so these are faults.
    const faults = [...state.unfinished, ...state.differs.map((text) => `The read-back differs: ${text}`)];
    if (faults.length > 0) throw new Error(`The import did not write everything. ${faults.join(" | ")}`);
  },
};

export const STEPS: readonly Step[] = [signIn, chooseFile, makePlan, buildPages, keepPairs, acceptQuestions, readRules, makeChoices, makeRatings, readDocuments, handOver, mapToDev, confirmImport];

// With no ratings, the page must still get the choice, because rates that Assist did not read block the import.
const skipRatings: Step = {
  name: "leave out the rating",
  showsResult: true,
  run: async (context) => {
    context.note(LEFT_OUT, pointsOf("The rating", await leaveOutRating(context)));
  },
};

export const stepsOf = ({ hasRatings = true, policy = "careful" }: { hasRatings?: boolean; policy?: PolicyName } = {}): readonly Step[] =>
  STEPS.flatMap((step) => (step === acceptQuestions && policy === "first" ? [] : step === makeRatings && !hasRatings ? [skipRatings] : [step]));
