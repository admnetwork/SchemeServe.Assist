// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { deferred, type FakeFetch } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { SPEC, addPage, addQuestion, modelFailure, planReply, sectionReply, specAct, questionsReply, startsReply, REPLIES, type ActBody } from "../../../test/spec-build";
import { q, rows } from "../../../test/spec-kennel";
import { buildIds } from "../../domain/build/built-bundle";
import type { MissingPart } from "../../jobs/build/spec-not-covered";
import { buildState, openPointsOf, toneOf as toneOfState, type BuildState, type OpenFacts } from "../../jobs/build/spec-outcome";
import type { PageView } from "../../jobs/build/spec-page-list";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import type { SpecContext } from "../../jobs/build/spec-context";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { NOT_COVERED_TEXT } from "./SpecNotCovered";
import { PAGE_TEXT } from "./SpecPageList";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SpecInContext } from "./SpecText";

// The state of a specification build is one answer (slice 19 Task 16, the review of 2026-12-31): the box of the status, the title, the strip,
// the lines of the pages, and the count of open points never disagree. Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel });
const box = () => status().closest(".banner")!;
const title = () => screen.getByRole("heading", { level: 1 });
const lines = () => [...document.querySelectorAll<HTMLElement>("[data-page]")];
const lineOf = (name: string) => lines().find((line) => line.querySelector(".page-row__title")?.textContent === name)!;
const pillOf = (name: string) => lineOf(name).querySelector(".mapping-pill")!;
const openPoints = () => Number(/(\d+) open points?$/.exec(screen.getByRole("list", { name: PAGE_TEXT.totals }).textContent ?? "")?.[1]);
const never = () => new Promise<Response>(() => {}) as unknown as Response;
const ended = () => waitFor(() => { expect(status().textContent).toContain(SPEC_BUILD_TEXT.done); expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull(); });

let context: SpecContext | undefined;
function Host({ api }: { api: FakeFetch }) {
  const [now, setNow] = useState<SpecContext>();
  context = now;
  return (
    <>
      <BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} }} jobs={buildJobs(api.fetch)} onSessionEnded={() => {}} onContext={setNow} />
      {now && <SpecInContext context={now} />}
    </>
  );
}
async function start(api: FakeFetch, text: string, isConfirmed = true) {
  render(<Host api={api} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  const confirm = await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  if (isConfirmed) fireEvent.click(confirm);
}
const leaveOutTexts = () => {
  const documents = () => within(document.querySelector<HTMLElement>(".documents-review")!);
  for (let next = documents().queryAllByRole("button", { name: /^Leave out/ })[0]; next !== undefined; next = documents().queryAllByRole("button", { name: /^Leave out/ })[0]) fireEvent.click(next);
};

const TWO = "1. Owner\nAsk the name.\n2. Fence\nAsk the fence.\n";
const onOnePage = () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1", "section-2"] }], notUsed: [] });
const onTwoPages = () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1"] }, { title: "Fences", sectionIds: ["section-2"] }], notUsed: [] });
const own = ({ section }: ActBody) => sectionReply({ operations: [addQuestion("Page1", section.title.includes("Owner") ? "Own" : "Fence")], notBuilt: null });
const KENNEL = `1. Kennel\n${rows("K1 | Kennel name | Text | Yes | ", "K2 | Vet name | Text | Yes | ", "K3 | Fence height | Text | Yes | ", "K4 | Owner age | Text | Yes | ")}`;
const kennelPlan = () => planReply({ pages: [{ title: "Kennel", sectionIds: ["section-1"] }], notUsed: [] });
const kennel = () => sectionReply({ operations: [addPage("PageKennel", "Kennel"), q("KennelName", "Kennel name")], notBuilt: null });

const wholeKennel = () => sectionReply({ operations: [addPage("PageKennel", "Kennel"), q("KennelName", "Kennel name"), q("VetName", "Vet name"), q("FenceHeight", "Fence height"), q("OwnerAge", "Owner age")], notBuilt: null });

type Tone = "working" | "stop" | "open" | "done";
const TONE_OF: Record<string, Tone> = { "spec-status--working": "working", "banner--stop": "stop", "banner--unknown-outcome": "open", "banner--all-done": "done" };
const toneOf = () => Object.entries(TONE_OF).find(([name]) => box().classList.contains(name))?.[1];
const stage = (name: string) => [...title().parentElement!.querySelectorAll("li")].find((one) => one.textContent?.includes(name))!;

const noQuestion = () => questionsReply([]);
const failedReading = { plan: onOnePage, section: own, list: () => modelFailure() };
// The second call of the section about the owner waits when the person stops.
async function stopInSecondCall() {
  let calls = 0;
  const again = () => { calls += 1; return calls === 1 ? sectionReply({ operations: [addQuestion("Page1", "Own")], notBuilt: null, needs: ["section-2"] }) : never(); };
  await start(specAct({ plan: () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1", "section-2"] }], notUsed: [], needs: { "section-1": [], "section-2": [] } }), section: (body) => (body.section.title.includes("Owner") ? again() : own(body)) }), TWO);
  importWithNoRules();
  await waitFor(() => expect(calls).toBe(2));
  press(SPEC_BUILD_TEXT.stopBuild);
  leaveOutTexts();
}

type Case = { name: string; run: () => Promise<void>; tone: Tone; title: RegExp; act: RegExp; points: number };
const CASES: Case[] = [
  { name: "running", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? never() : own(body)) }), TWO); await waitFor(() => expect(pillOf("Client Details").textContent).toBe("In progress")); }, tone: "working", title: /: building 2 of 2$|: building, 1 of 2 complete$/, act: /building/, points: 4 },
  { name: "stopped in the sections", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? never() : own(body)) }), TWO); await waitFor(() => expect(pillOf("Client Details").textContent).toBe("In progress")); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "stop", title: /: not complete$/, act: /not complete/, points: 7 },
  { name: "stopped in the reading of the text", run: async () => { let calls = 0; await start(specAct({ plan: onOnePage, section: own, list: () => { calls += 1; return never(); } }), TWO); importWithNoRules(); await waitFor(() => expect(calls).toBeGreaterThan(0)); await waitFor(() => expect(status().textContent).toContain(SPEC_BUILD_TEXT.inProgress)); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "open", title: /: not complete$/, act: /not complete/, points: 6 },
  { name: "stopped in the correction", run: async () => { let calls = 0; await start(specAct({ plan: kennelPlan, section: kennel, correct: () => { calls += 1; return never(); } }), KENNEL); importWithNoRules(); await waitFor(() => expect(calls).toBe(1)); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "open", title: /: not complete$/, act: /not complete/, points: 7 },
  { name: "failed", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? modelFailure(3046) : own(body)) }), TWO); importWithNoRules(); await ended(); }, tone: "stop", title: /: not complete$/, act: /not complete/, points: 6 },
  { name: "built in part", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => sectionReply({ operations: [addQuestion("Page1", body.section.title.includes("Owner") ? "Own" : "Fence")], notBuilt: body.section.title.includes("Fence") ? "The gate is a rule." : null }) }), TWO); importWithNoRules(); await ended(); }, tone: "open", title: /: ready to import, 1 part not covered$/, act: /built, 1 part not covered/, points: 6 },
  { name: "a page with no question", run: async () => { await start(specAct({ plan: onTwoPages, section: own }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 3 open points$/, act: /built, 3 open points/, points: 3 },
  { name: "a section on no page", run: async () => { await start(specAct({ plan: () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1"] }], notUsed: [{ sectionId: "section-2", reason: "It asks nothing." }] }), section: own }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 1 part not covered$/, act: /built, 1 part not covered/, points: 2 },
  { name: "open document texts", run: async () => { await start(specAct({ plan: onOnePage, section: own }), TWO); importWithNoRules(); await ended(); }, tone: "open", title: /: ready to import, 5 open points$/, act: /built, 5 open points/, points: 5 },
  { name: "all complete", run: async () => { await start(specAct({ plan: kennelPlan, section: wholeKennel }), KENNEL); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "done", title: /: ready to import$/, act: /built$/, points: 0 },
  { name: "each reading of the text failed", run: async () => { await start(specAct(failedReading), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 2 open points$/, act: /built, 2 open points/, points: 2 },
  { name: "the model found no question in the text", run: async () => { await start(specAct({ plan: onOnePage, section: own, list: noQuestion }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 2 open points$/, act: /built, 2 open points/, points: 2 },
  { name: "stopped while a second call waits", run: stopInSecondCall, tone: "open", title: /: not complete$/, act: /not complete/, points: 4 },
];

describe("one state for the whole build", () => {
  it.each(CASES)("$name", async ({ run, tone, title: expected, act: words, points }) => {
    await run();
    await waitFor(() => expect(toneOf()).toBe(tone));
    expect(title().textContent).toMatch(expected);
    expect(stage("Act").textContent).toMatch(words);
    expect(openPoints()).toBe(points);
    // Green only when each part of the page agrees.
    const amber = document.querySelectorAll(".page-row--choice, .page-row--unresolved").length;
    if (tone === "done") expect(amber).toBe(0);
    if (amber > 0) expect(openPoints()).toBeGreaterThan(0);
    // The lines of the pages never show more points than the total.
    const onLines = lines().reduce((sum, line) => sum + [...(line.querySelector(".mapping-pill")!.textContent ?? "").matchAll(/(\d+)/g)].reduce((all, [, n]) => all + Number(n), 0), 0);
    expect(onLines).toBeLessThanOrEqual(openPoints());
  });
});

it("counts a second call that waits on the line of its page", async () => {
  await stopInSecondCall();
  expect(status().textContent).toContain(SPEC_BUILD_TEXT.againLater(1));
  // Assist did not compare the 2 sections yet, and one of them needs one more call.
  expect(pillOf("Client Details").textContent).toBe("3 open points");
  expect(pillOf("Client Details").className).toContain("choice");
});

const SECTION = { sectionId: "section-1", state: "built", items: [], notBuilt: null };
const COMPLETE = {
  work: undefined, build: { pages: [{ title: "Kennel", sections: [SECTION] }] }, plan: { pages: [], notUsed: [] }, planProblems: [], canGoOn: false, leftOut: {}, leftOutConditions: [], corrections: undefined, buildsAgain: [],
  notCheckedCounts: { decide: 0, compare: 0 }, conditionsNotChecked: false, partsNotChecked: false, suggest: undefined, result: undefined, askedTwice: { groups: [], names: new Map() }, canSuggestAgain: false, askedAgainst: [], noAsks: [],
};
const NO_FACTS: OpenFacts = { unread: 0, notRead: 0, base: 0, plan: 0, suggestions: 0, rules: 0, rates: 0, documents: 0 };
type Fact = { spec?: object; section?: object; reasons?: number; missing?: MissingPart; empty?: true; checks?: number; facts?: Partial<OpenFacts> };
const FACTS: [string, BuildState, Fact][] = [
  ["the build runs", "working", { spec: { work: { step: "sections", running: [], waiting: [] } } }],
  ["Assist looks for missing questions", "looking", { spec: { work: { step: "suggest" } } }],
  ["a section failed", "not-complete", { section: { state: "failed" }, missing: { kind: "failed" } }],
  ["a section did not run", "not-complete", { section: { state: "not-run" }, missing: { kind: "not-run" } }],
  ["a stopped run can go on", "not-complete", { spec: { canGoOn: true } }],
  ["a second call waits", "open", { spec: { buildsAgain: [{ sectionId: "section-1" }] } }],
  ["a reason blocks the import", "blocked", { reasons: 1 }],
  ["a section has a reason of the person", "open", { missing: { kind: "left-out", reason: "Not here" } }],
  ["a section has a reason of the model", "open", { missing: { kind: "not-built", reason: "A rule" } }],
  ["a section is built in part", "open", { missing: { kind: "in-part", reason: "A rule" } }],
  ["parts of a reply are not used", "open", { missing: { kind: "skipped", count: 1 } }],
  ["a section did not see a table", "open", { missing: { kind: "not-seen", count: 1 } }],
  ["a question is missing", "open", { missing: { kind: "questions", count: 1 } }],
  ["a condition is missing", "open", { missing: { kind: "conditions", count: 1 } }],
  ["a section that asks is on no page", "open", { missing: { kind: "asks" } }],
  ["a section is on no page", "open", { missing: { kind: "no-page" } }],
  ["a page has no question", "open", { empty: true }],
  ["a part to decide", "open", { spec: { notCheckedCounts: { decide: 1, compare: 0 } } }],
  ["a part to compare", "open", { spec: { notCheckedCounts: { decide: 0, compare: 1 } } }],
  ["the check of the conditions failed", "open", { spec: { conditionsNotChecked: true } }],
  ["the check of the parts failed", "open", { spec: { partsNotChecked: true } }],
  ["a section, a text, a match, a place, or an answer that Assist did not check", "open", { checks: 1 }],
  ["a suggestion waits", "open", { spec: { suggest: { suggestions: [{ id: "a" }], accepted: [], notes: [], missing: [] } } }],
  ["a PDF page that Assist cannot read", "open", { facts: { unread: 1 } }],
  ["a part not read for missing questions", "open", { facts: { notRead: 1 } }],
  ["a part that the reference scheme does not have", "open", { facts: { base: 1 } }],
  ["a point of the plan", "open", { facts: { plan: 1 } }],
  ["a point of the suggestions", "open", { facts: { suggestions: 1 } }],
  ["a rule that Assist cannot build", "open", { facts: { rules: 1 } }],
  ["a rate that Assist did not build", "open", { facts: { rates: 1 } }],
  ["a decision, a text, or a match of the documents", "open", { facts: { documents: 1 } }],
];

function stateWith({ spec = {}, section = {}, reasons = 0, missing, empty, checks = 0, facts = {} }: Fact) {
  const now = { ...COMPLETE, build: { pages: [{ title: "Kennel", sections: [{ ...SECTION, ...section }] }] }, ...spec } as unknown as SpecBuildState;
  const parts = missing === undefined ? [] : [{ sectionId: "section-1", title: "Kennel", isOnPage: true, blocks: false, parts: [missing] }];
  const pages = empty ? [{ state: "empty" } as PageView] : [];
  const openPoints = openPointsOf(now, { reasons, missing: parts, pages, checks, facts: { ...NO_FACTS, ...facts } });
  const outcome = { canGo: reasons === 0, reasons, notCovered: parts.length, openPoints };
  return { state: buildState(now, outcome), tone: toneOfState(buildState(now, outcome), outcome) };
}

it("is green only with no open fact", () => expect(stateWith({})).toEqual({ state: "complete", tone: "done" }));

it.each(FACTS)("is not green when %s", (_name, state, fact) => {
  const now = stateWith(fact);
  expect(now.state).toBe(state);
  expect(now.tone).not.toBe("done");
});

it("says that Assist keeps the words only when there are typed words", async () => {
  let isGood = false;
  await start(specAct({ plan: onOnePage, section: (body) => (isGood ? own(body) : modelFailure(3046)) }), TWO);
  await ended();
  press(/^Do not build these 2 sections/);
  press(/^Cancel: do not build the 2 open sections/);
  isGood = true;
  for (const name of ["1. Owner", "2. Fence"]) {
    press(`${SPEC_BUILD_TEXT.runAgain}: ${name}`);
    await ended();
  }
  await waitFor(() => expect(pillOf("Client Details").textContent).not.toContain("failed"));
  expect(screen.queryByText(PAGE_TEXT.noneOpen)).toBeNull();
});

it("gives an open state to a planned page with no question", async () => {
  await start(specAct({ plan: onTwoPages, section: own }), TWO);
  await ended();
  expect(pillOf("Fences").textContent).toBe("No question, 1 open point");
  expect(pillOf("Fences").className).toContain("choice");
  await waitFor(() => expect(lineOf("Fences").getAttribute("aria-expanded")).toBe("true"));
});

it("counts the missing questions on the line of the page, and in the total, also after a stop in the correction", async () => {
  let calls = 0;
  await start(specAct({ plan: kennelPlan, section: kennel, correct: () => { calls += 1; return never(); } }), KENNEL);
  importWithNoRules();
  await waitFor(() => expect(calls).toBe(1));
  press(SPEC_BUILD_TEXT.stopBuild);
  leaveOutTexts();
  expect(pillOf("Kennel").textContent).toBe("3 open points");
  // Assist did not look for missing questions yet.
  expect(openPoints()).toBe(4);
});

it("puts the focus on a section that has only a note of the model", async () => {
  await start(specAct(), SPEC);
  await ended();
  press(NOT_COVERED_TEXT.toSection("2. Premises"));
  expect(document.activeElement?.textContent).toBe("2. Premises");
});

it("closes the text in Context when a new plan divides the specification again", async () => {
  const filler = "It also says why the fact is needed. ".repeat(90).trim();
  const text = `The owner gives a name and an address. ${filler}\n\nEach dog needs a breed. ${filler}\n\nEach cat needs a colour. ${filler}\n`;
  const starts = [{ quote: "Each dog needs a breed", title: "Dogs" }, { quote: "Each cat needs a colour", title: "Cats" }];
  let isGood = false;
  const api = specAct({ divide: () => (isGood ? startsReply([{ quote: "The owner gives a name", title: "Owner" }, { quote: "and an address", title: "Address" }, ...starts]) : modelFailure(3046)), plan: ({ sections }) => planReply({ pages: [{ title: "Kennel", sectionIds: sections.map(({ id }) => id) }], notUsed: [] }) });
  await start(api, text, false);
  press(/^Part 2 of/);
  expect(context?.open?.sectionId).toBe("section-2");
  isGood = true;
  press(SPEC_PLAN_TEXT.again);
  await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(2));
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  expect(context?.open).toBeUndefined();
  expect(document.querySelector(".spec-context__row--open")).toBeNull();
});

it("opens a page with a problem at the end of the run while the person is in the list, and keeps the focus and the place", async () => {
  const wait = deferred<Response>();
  await start(specAct({ section: (body) => (body.section.title === "1. Proposer" ? modelFailure(3046) : body.section.title === "3. Heating" ? (wait.promise as unknown as Response) : sectionReply(REPLIES[body.section.title])) }), SPEC);
  await waitFor(() => expect(pillOf("Client Details").textContent).toContain("1 failed"));
  const line = lineOf("Premises");
  line.focus();
  // The open page above pushes the line down by 200 pixels.
  const rect = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this === line ? new DOMRect(0, lineOf("Client Details").getAttribute("aria-expanded") === "true" ? 500 : 300, 100, 30) : rect.call(this);
  });
  const scroller = document.scrollingElement ?? document.documentElement;
  scroller.scrollTop = 50;
  wait.resolve(sectionReply(REPLIES["3. Heating"]));
  await ended();
  await waitFor(() => expect(lineOf("Client Details").getAttribute("aria-expanded")).toBe("true"));
  expect(document.activeElement).toBe(line);
  expect(scroller.scrollTop).toBe(250);
});

it("keeps the typed reason for a group when fewer than 2 of its sections stay open", async () => {
  let isGood = false;
  await start(specAct({ plan: onOnePage, section: (body) => (isGood && body.section.title.includes("Owner") ? own(body) : modelFailure(3046)) }), TWO);
  await ended();
  const reason = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Reason not to build the .* sections? of Client Details/ });
  press(/^Do not build these 2 sections/);
  fireEvent.change(reason(), { target: { value: "Another system" } });
  isGood = true;
  press(`${SPEC_BUILD_TEXT.runAgain}: 1. Owner`);
  await waitFor(() => expect(pillOf("Client Details").textContent).toMatch(/^1 failed/));
  await ended();
  expect(reason().value).toBe("Another system");
  fireEvent.submit(reason().closest("form")!);
  await waitFor(() => expect(pillOf("Client Details").textContent).toBe("1 left out, 1 open point"));
  expect(screen.queryByRole("textbox", { name: /of Client Details/ })).toBeNull();
});

it("renders only the pages that a result changes, with 40 pages and some of them open", async () => {
  const names = Array.from({ length: 40 }, (_one, index) => `Subject ${index + 1}`);
  const text = names.map((name, index) => `${index + 1}. ${name}\nAsk the value of ${name}.\n`).join("");
  const waits = new Map(["Subject 39", "Subject 40"].map((name) => [name, deferred<Response>()]));
  const replyFor = (name: string) => { const id = name.replace(" ", ""); return sectionReply({ operations: [addPage(`P${id}`, `Page ${name}`), addQuestion(`P${id}`, id, { text: `Value of ${name}` })], notBuilt: null }); };
  await start(specAct({ plan: () => planReply({ pages: names.map((name, index) => ({ title: `Page ${name}`, sectionIds: [`section-${index + 1}`] })), notUsed: [] }), section: ({ section }) => { const name = section.title.replace(/^\d+\. /, ""); return (waits.get(name)?.promise as unknown as Response) ?? replyFor(name); } }), text);
  await waitFor(() => expect(lines().filter((line) => line.textContent?.endsWith("Built"))).toHaveLength(38), { timeout: 20_000 });
  for (const name of ["Page Subject 1", "Page Subject 2", "Page Subject 40"]) fireEvent.click(lineOf(name));
  await act(() => new Promise((done) => setTimeout(done, 50)));
  const heads = vi.spyOn(PAGE_TEXT, "counts");
  const bodies = vi.spyOn(PAGE_TEXT, "sectionsOf");
  // Assist builds one section at a time here, so the result of section 39 also starts section 40.
  waits.get("Subject 39")!.resolve(replyFor("Subject 39"));
  await waitFor(() => expect(pillOf("Page Subject 39").textContent).toBe("Built"));
  expect(new Set(heads.mock.calls.map(([view]) => view.title))).toEqual(new Set(["Page Subject 39", "Page Subject 40"]));
  expect(new Set(bodies.mock.calls.map(([name]) => name))).toEqual(new Set(["Page Subject 40"]));
  expect(heads.mock.calls.length).toBeLessThanOrEqual(4);
}, 40_000);
