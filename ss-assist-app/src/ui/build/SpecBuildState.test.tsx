// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { deferred, type FakeFetch } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { SPEC, addPage, addQuestion, modelFailure, planReply, sectionReply, specAct, questionsReply, startsReply, REPLIES, type ActBody } from "../../../test/spec-build";
import { checklistOf, kennel as kennelBuild, q, rows } from "../../../test/spec-kennel";
import { buildIds } from "../../domain/build/built-bundle";
import type { RequestedItem, RequestReason } from "../../domain/build/documents/requested";
import type { DocumentsReview } from "../../domain/build/documents/review";
import type { EditPlace } from "../../domain/build/ratings/edits";
import type { RateUnitState } from "../../domain/build/ratings/read";
import type { RatingReview } from "../../domain/build/ratings/review";
import type { MatchedUnit } from "../../domain/build/rules/match";
import type { GroupQuestion } from "../../domain/build/rules/decision-questions";
import type { OppositeCheck } from "../../domain/build/rules/opposite";
import type { NoPriceView } from "../../domain/build/rules/no-price-rules";
import type { ReferCellView } from "../../domain/build/rules/refer-cells";
import type { Review } from "../../domain/build/rules/review";
import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import type { JoinRecord, SectionFailure, SectionState } from "../../domain/build/spec-build";
import type { TextRead } from "../../domain/build/spec-checklist";
import type { Fault, SectionComparison } from "../../domain/build/spec-compare";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import { startCorrections, type CorrectionState } from "../../domain/build/spec-correct-loop";
import type { Division } from "../../domain/build/spec-divide";
import type { PartsNotChecked } from "../../domain/build/spec-not-checked";
import type { SpecResult, SpecReview } from "../../domain/build/spec-result";
import type { SuggestFailure, SuggestState } from "../../domain/build/spec-suggest";
import { specChecks } from "../../jobs/build/spec-checks";
import type { MissingPart } from "../../jobs/build/spec-not-covered";
import { buildState, openPointsOf, toneOf as toneOfState, type BuildState, type OpenFacts } from "../../jobs/build/spec-outcome";
import type { RuleCheck } from "../../jobs/build/spec-open-facts";
import type { Opposites } from "../../jobs/build/useOpposites";
import type { PageView } from "../../jobs/build/spec-page-list";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import type { SpecContext } from "../../jobs/build/spec-context";
import { BuildPanel } from "./BuildPanel";
import { COMPARED_TEXT } from "./ComparedTick";
import { SPEC_BUILD_TEXT, specStages, specTitle } from "./SpecBuild";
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

// The second call of the section about the owner fails, so its first result stays.
async function failSecondCall() {
  let calls = 0;
  const replies = ["K1 | Kennel name | Text | Yes | ", "K2 | Vet name | Text | Yes | "].map((row, index) => `${index + 1}. ${index === 0 ? "Kennel" : "Vet"}\n${rows(row)}`);
  const kennelOne = () => { calls += 1; return calls === 1 ? sectionReply({ operations: [addQuestion("Page1", "KennelName", { text: "Kennel name", required: true })], notBuilt: null, needs: ["section-2"] }) : modelFailure(3046); };
  await start(specAct({ plan: () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1", "section-2"] }], notUsed: [], needs: { "section-1": [], "section-2": [] } }), section: (body) => (body.section.title.includes("Kennel") ? kennelOne() : sectionReply({ operations: [addQuestion("Page1", "VetName", { text: "Vet name", required: true })], notBuilt: null })) }), replies.join(""));
  importWithNoRules();
  await ended();
  expect(calls).toBeGreaterThan(1);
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
  { name: "the second call of a section failed", run: failSecondCall, tone: "open", title: /: ready to import, 1 open point$/, act: /built, 1 open point/, points: 1 },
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
  work: undefined, build: { pages: [{ title: "Kennel", sections: [SECTION] }] }, plan: { pages: [], notUsed: [] }, planProblems: [], canGoOn: false, leftOut: {}, leftOutConditions: [], corrections: undefined, buildsAgain: [], compared: {},
  notCheckedCounts: { decide: 0, compare: 0 }, conditionsNotChecked: false, partsNotChecked: false, suggest: undefined, result: undefined, askedTwice: { groups: [], names: new Map() }, canSuggestAgain: false, askedAgainst: [], noAsks: [],
};
const NO_FAULT = startCorrections(kennelBuild({ operations: [q("KennelName", "Kennel name")] }), checklistOf(rows("K1 | Kennel name | Text | Yes | ")));
const ONE_FAULT = kennelBuild({ operations: [q("StartDate", "Start date")] });
const NO_FACTS: OpenFacts = { unread: 0, notRead: 0, base: 0, plan: 0, suggestions: 0, rules: 0, ruleCheck: 0, rates: 0, documents: 0 };
type Fact = { spec?: object; ruleCheck?: RuleCheck; section?: object; reasons?: number; missing?: MissingPart; empty?: true; checks?: number | "from the build"; facts?: Partial<OpenFacts> };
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
  ["a section did not see a section that it needs", "open", { spec: { build: { pages: [{ title: "Kennel", sections: [{ ...SECTION, joined: [{ kind: "need-not-seen", sectionIds: ["section-2"] }] }] }] } }, checks: "from the build" }],
  ["two sections ask the same words", "open", { spec: { build: { pages: [{ title: "Kennel", sections: [{ ...SECTION, joined: [{ kind: "renamed", text: "Name", from: "Name", to: "Name2", alsoIn: "section-2" }] }] }] } }, checks: "from the build" }],
  ["a fault stays after the correction", "open", { spec: { corrections: startCorrections(ONE_FAULT, checklistOf(rows("K1 | Start date | Date | Yes | "))) } }],
  ["a suggestion waits", "open", { spec: { suggest: { suggestions: [{ id: "a" }], accepted: [], notes: [], missing: [] } } }],
  ["a PDF page that Assist cannot read", "open", { facts: { unread: 1 } }],
  ["a part not read for missing questions", "open", { facts: { notRead: 1 } }],
  ["a part that the reference scheme does not have", "open", { facts: { base: 1 } }],
  ["a point of the plan", "open", { facts: { plan: 1 } }],
  ["a point of the suggestions", "open", { facts: { suggestions: 1 } }],
  ["a rule that Assist cannot build", "open", { facts: { rules: 1 } }],
  ["Assist still compares the rules with the whole specification", "open", { ruleCheck: "running" }],
  ["the check of the rules against the whole specification failed, or left out a rule", "open", { facts: { ruleCheck: 1 } }],
  ["a rate that Assist did not build", "open", { facts: { rates: 1 } }],
  ["a decision, a text, or a match of the documents", "open", { facts: { documents: 1 } }],
];

function stateWith({ spec = {}, section = {}, reasons = 0, missing, empty, checks = 0, facts = {}, ruleCheck }: Fact) {
  const now = { ...COMPLETE, build: { pages: [{ title: "Kennel", sections: [{ ...SECTION, ...section }] }] }, ...spec } as unknown as SpecBuildState;
  const parts = missing === undefined ? [] : [{ sectionId: "section-1", title: "Kennel", isOnPage: true, blocks: false, parts: [missing] }];
  const pages = empty ? [{ state: "empty" } as PageView] : [];
  const openPoints = openPointsOf(now, { reasons, missing: parts, pages, checks: checks === "from the build" ? specChecks({ ...now, sections: [], corrections: NO_FAULT }).total : checks, facts: { ...NO_FACTS, ...facts } });
  const outcome = { canGo: reasons === 0, reasons, notCovered: parts.length, openPoints, ruleCheck };
  return { state: buildState(now, outcome), tone: toneOfState(buildState(now, outcome), outcome) };
}

it("is green only with no open fact", () => expect(stateWith({})).toEqual({ state: "complete", tone: "done" }));

it("says in the title and in the strip that Assist still compares the rules", () => {
  const spec = { ...COMPLETE, sections: [] } as unknown as SpecBuildState;
  const outcome = { canGo: true, reasons: 0, notCovered: 0, openPoints: 0 };
  expect(specTitle("a.txt", spec, { ...outcome, ruleCheck: "running" })).toBe("Build from a.txt: ready to import, comparing the rules");
  expect(specStages(spec, { ...outcome, ruleCheck: "running" }).find(({ name }) => name === "Act")).toMatchObject({ done: false, state: "differs", status: expect.stringContaining("comparing the rules") });
  expect(specTitle("a.txt", spec, outcome)).toBe("Build from a.txt: ready to import");
});

it.each(FACTS)("is not green when %s", (_name, state, fact) => {
  const now = stateWith(fact);
  expect(now.state).toBe(state);
  expect(now.tone).not.toBe("done");
});

// "I have compared this" (Nic, 2026-12-31).
const tick = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const pageTick = (page: string) => `${COMPARED_TEXT.page}: ${page}`;
const openPage = (page: string) => { if (lineOf(page).getAttribute("aria-expanded") === "false") fireEvent.click(lineOf(page)); };

it("is green after the person compared each page, and amber again without the tick", async () => {
  await start(specAct({ plan: onTwoPages, section: ({ section }) => sectionReply({ operations: section.title.includes("Owner") ? [addQuestion("Page1", "Own")] : [addPage("PageFences", "Fences"), addQuestion("PageFences", "Fence")], notBuilt: null }), list: () => modelFailure() }), TWO);
  importWithNoRules();
  await ended();
  leaveOutTexts();
  expect(toneOf()).toBe("open");
  expect(openPoints()).toBe(2);
  openPage("Client Details");
  fireEvent.click(tick(pageTick("Client Details")));
  // One page is not the whole build.
  expect(pillOf("Client Details").textContent).toBe("Compared by you");
  expect(pillOf("Client Details").className).toContain("matched");
  expect(toneOf()).toBe("open");
  expect(openPoints()).toBe(1);
  openPage("Fences");
  fireEvent.click(tick(pageTick("Fences")));
  expect(toneOf()).toBe("done");
  expect(openPoints()).toBe(0);
  expect(title().textContent).toMatch(/: ready to import$/);
  expect(status().textContent).toContain(COMPARED_TEXT.status(2));
  fireEvent.click(tick(pageTick("Fences")));
  expect(toneOf()).toBe("open");
  expect(openPoints()).toBe(1);
});

// The page about the kennel names a question of the page about the fences. "Run again" changes that question.
it("removes the tick of a page when its points change with a question of another page", async () => {
  const text = `1. Kennel\n${rows("K1 | Kennel name | Text | Yes | ", "K2 | Vet name | Text | Yes | ")}2. Fence\n${rows("K3 | Fence height | Text | Yes | ")}`;
  let calls = 0;
  const section = ({ section: { title: of } }: ActBody) => {
    if (of.includes("Kennel")) return sectionReply({ operations: [addQuestion("Page1", "KennelName", { text: "Kennel name", required: true })], notBuilt: null });
    calls += 1;
    const isFirst = calls === 1;
    const vet = isFirst ? { text: "Vet name", controlType: "TextArea", required: true } : { text: "Vet name", controlType: "Text", required: false };
    // Assist does not use the question with the wrong type, so the section can run again.
    const wrong = isFirst ? [addQuestion("PageFences", "FenceKind", { text: "Which fence?", controlType: "NoSuchType" })] : [];
    return sectionReply({ operations: [addPage("PageFences", "Fences"), addQuestion("PageFences", "FenceHeight", { text: "Fence height", required: true }), ...wrong, addQuestion("PageFences", "VetName", vet)], notBuilt: null });
  };
  await start(specAct({ plan: onTwoPages, section }), text);
  importWithNoRules();
  await ended();
  leaveOutTexts();
  openPage("Client Details");
  expect(screen.getByRole("button", { name: /^Go to the part to decide/ })).toBeTruthy();
  fireEvent.click(tick(pageTick("Client Details")));
  expect(pillOf("Client Details").textContent).toBe("Compared by you");
  // The status asks for no part that the person closed.
  expect(screen.queryByRole("button", { name: /to decide$/ })).toBeNull();
  expect(status().textContent).not.toContain("to decide");
  openPage("Fences");
  press(`${SPEC_BUILD_TEXT.runAgain}: 2. Fence`);
  await waitFor(() => expect(calls).toBe(2));
  await ended();
  leaveOutTexts();
  expect(pillOf("Client Details").textContent).toBe("2 open points");
  expect(tick(pageTick("Client Details")).checked).toBe(false);
  expect(screen.getByText(new RegExp(COMPARED_TEXT.changed))).toBeTruthy();
  expect(toneOf()).toBe("open");
});

it("keeps a part that is not covered open after the tick", async () => {
  await start(specAct({ plan: kennelPlan, section: kennel }), KENNEL);
  importWithNoRules();
  await ended();
  leaveOutTexts();
  openPage("Kennel");
  for (const box of screen.queryAllByRole<HTMLInputElement>("checkbox", { name: new RegExp(`^(${COMPARED_TEXT.page}|${COMPARED_TEXT.rest})`) })) if (!box.checked) fireEvent.click(box);
  expect(toneOf()).toBe("open");
  expect(openPoints()).toBeGreaterThan(0);
  expect(pillOf("Kennel").textContent).toMatch(/open point/);
});

const at = (fact: string) => ({ fact });
const closed = (reason: string) => ({ closed: reason });
type Entry = ReturnType<typeof at> | ReturnType<typeof closed>;
type Kinds<K extends string> = Record<K, Entry>;
type Built = Extract<SectionState, { state: "built" }>;
type Read = Extract<TextRead, { state: "read" }>;

const UNCHECKED = at("a section, a text, a match, a place, or an answer that Assist did not check");
const FAULT = at("a fault stays after the correction");
const TO_DECIDE = at("a part to decide");
const TO_COMPARE = at("a part to compare");
const NOT_READ = at("a part not read for missing questions");
const PLAN = at("a point of the plan");
const SUGGESTIONS = at("a point of the suggestions");
const RULES = at("a rule that Assist cannot build");
const CHECK_RUNS = at("Assist still compares the rules with the whole specification");
const CHECK_FAILED = at("the check of the rules against the whole specification failed, or left out a rule");
const RATES = at("a rate that Assist did not build");
const DOCUMENTS = at("a decision, a text, or a match of the documents");
const BLOCKS = at("a reason blocks the import");
const FAILED = at("a section failed");
const INPUT = closed("It is the input or the result, and not a finding");
const DONE = closed("Code or the person settled it");
const PARTLY = closed("The kinds of its records are in this list");

const KINDS = {
  section: { "not-run": at("a section did not run"), built: PARTLY, "not-built": at("a section has a reason of the model"), failed: FAILED } satisfies Kinds<SectionState["state"]>,
  failure: { "call-failed": FAILED, unreadable: FAILED, "empty-reply": FAILED, "not-applied": FAILED, "check-failed": FAILED } satisfies Kinds<SectionFailure["kind"]>,
  built: { sectionId: INPUT, state: INPUT, items: INPUT, conditions: PARTLY, notBuilt: at("a section is built in part"), checks: BLOCKS, refused: closed("The person gave the options of the list"), joined: PARTLY, skipped: at("parts of a reply are not used") } satisfies Kinds<keyof Built>,
  joined: { "need-not-seen": at("a section did not see a section that it needs"), renamed: at("two sections ask the same words"), "not-seen": at("a section did not see a table") } satisfies Kinds<JoinRecord["kind"]>,
  condition: { built: DONE, "not-built": at("a condition is missing") } satisfies Kinds<ConditionRecord["state"]>,
  comparison: { compared: DONE, "not-read": UNCHECKED, "no-result": FAILED, "not-in-plan": at("a section is on no page") } satisfies Kinds<SectionComparison["state"]>,
  compared: { sectionId: INPUT, state: PARTLY, matches: DONE, faults: PARTLY, leftOut: at("a section is built in part"), unsure: UNCHECKED, notChecked: PARTLY, notSaid: closed("The specification says nothing about it") } satisfies Kinds<keyof SectionComparison>,
  fault: { missing: at("a question is missing"), invented: FAULT, type: FAULT, options: FAULT, "no-options": BLOCKS, wording: FAULT, required: FAULT, condition: FAULT } satisfies Kinds<Fault["kind"]>,
  parts: { decide: TO_DECIDE, compare: TO_COMPARE, optional: TO_DECIDE, kept: closed("A rule of SchemeServe decides"), notUsed: TO_DECIDE, notUsedClosed: DONE, notSaid: closed("The specification says nothing about it"), policyCovers: TO_COMPARE, besideTable: TO_COMPARE, unclear: TO_DECIDE, unclearGiven: TO_COMPARE, counts: PARTLY } satisfies Kinds<keyof PartsNotChecked>,
  reading: { read: PARTLY, failed: UNCHECKED, "not-run": UNCHECKED } satisfies Kinds<TextRead["state"]>,
  refused: { "no-quote": closed("The specification does not have the words"), "other-words": closed("The words are about another fact"), "long-quote": UNCHECKED, "not-asked": closed("The text says that it is not needed"), "two-times": DONE, "taken-back": closed("A later sentence takes it back"), "change-unclear": UNCHECKED, "changes-earlier": DONE, "no-ask": PLAN, "in-one-box": DONE } satisfies Kinds<Read["refused"][number]["why"]>,
  correction: { build: INPUT, checklist: PARTLY, next: at("a stopped run can go on"), done: INPUT, progress: INPUT, answers: closed("The fault itself counts"), texts: DONE, required: DONE, kept: closed("A rule of SchemeServe decides"), moves: DONE, notMoved: UNCHECKED, stayed: UNCHECKED, given: DONE, changes: UNCHECKED, corrected: DONE, renamed: DONE, problems: closed("The fault itself counts"), calls: INPUT } satisfies Kinds<keyof CorrectionState>,
  twice: { open: TO_DECIDE, kept: DONE, both: DONE } satisfies Kinds<TwiceGroup["state"]>,
  division: { sections: INPUT, by: PLAN, notPlaced: closed("The words have no clear place, and no text is lost"), failedParts: PLAN, tooMany: closed("Code cut the text, and no text is lost"), general: INPUT, generalNotUsed: PLAN, changes: INPUT, changesNotUsed: PLAN } satisfies Kinds<keyof Division>,
  suggest: { suggestions: at("a suggestion waits"), dropped: closed("The specification does not support it, or the build has it"), notes: SUGGESTIONS, droppedNotes: closed("They are about no question of the build"), seen: SUGGESTIONS, replies: INPUT, asked: INPUT, missing: NOT_READ, accepted: DONE } satisfies Kinds<keyof SuggestState>,
  suggestFailure: { "call-failed": NOT_READ, "too-large": NOT_READ, unreadable: NOT_READ, stopped: NOT_READ, failures: NOT_READ } satisfies Kinds<SuggestFailure["kind"]>,
  result: { build: INPUT, coverage: PARTLY, suggested: SUGGESTIONS, conditions: PARTLY, failedChecks: BLOCKS, importState: BLOCKS } satisfies Kinds<keyof SpecResult>,
  review: { tables: closed("A list of what Assist built"), addedColumns: closed("A list of what Assist built"), addedOptions: closed("A list of what Assist built"), otherPages: closed("A list of what Assist built"), emptyPages: at("a page has no question"), conditions: PARTLY } satisfies Kinds<keyof SpecReview>,
  rules: { items: RULES, pairs: BLOCKS, units: RULES, noRule: closed("The model found no rule, and no word shows one"), notes: RULES, timed: INPUT, counts: PARTLY, open: BLOCKS, accepted: DONE } satisfies Kinds<keyof Review>,
  ruleItem: { built: DONE, decision: BLOCKS, "left-out": DONE, "not-built": RULES } satisfies Kinds<Review["items"][number]["state"]>,
  ruleUnit: { done: DONE, "not-built": RULES, failed: BLOCKS, waiting: BLOCKS } satisfies Kinds<MatchedUnit["state"]>,
  // A question that a rule reads and that not each client must answer. Its reason comes from settledPart.
  questionChoice: { open: BLOCKS, "when-it-matters": DONE, required: DONE, optional: DONE } satisfies Kinds<NonNullable<GroupQuestion["choice"]> | "open">,
  // The review asks about each text that disagrees with a rule, and an open decision blocks.
  opposites: { found: BLOCKS, check: PARTLY, missing: CHECK_FAILED, runAgain: INPUT } satisfies Kinds<keyof Opposites>,
  ruleCheck: { running: CHECK_RUNS, failed: CHECK_FAILED, done: DONE } satisfies Kinds<OppositeCheck>,
  rates: { read: PARTLY, spec: INPUT, shown: INPUT, places: PARTLY, rating: BLOCKS, prepared: INPUT, faults: BLOCKS, open: PARTLY, agreed: DONE, noRow: RATES, notBuilt: RATES, noPrice: PARTLY, referCells: PARTLY, iptRate: RATES, examples: closed("Example prices only"), notEqual: BLOCKS, others: closed("Example prices only"), afterRenewal: closed("Example prices only") } satisfies Kinds<keyof RatingReview>,
  rateQuestion: { ipt: RATES, cell: BLOCKS, check: RATES } satisfies Kinds<RatingReview["open"][number]["kind"]>,
  ratePlace: { applied: DONE, "spec-changed": RATES, gone: BLOCKS } satisfies Kinds<EditPlace["state"]>,
  rateUnit: { item: DONE, "no-rate": closed("The model gave a reason, and an open amount is in notBuilt"), "not-built": RATES, failed: BLOCKS, waiting: BLOCKS, "not-sent": RATES } satisfies Kinds<RateUnitState["state"]>,
  noPrice: { refers: DONE, "refers-already": DONE, without: DONE, "needs-level": BLOCKS, "no-rule": BLOCKS } satisfies Kinds<NoPriceView["state"] | ReferCellView["state"]>,
  documents: { documents: INPUT, items: PARTLY, counts: PARTLY, wordings: DOCUMENTS, questions: INPUT, leftOut: closed("The questions that the type of the document leaves out"), mentions: DOCUMENTS, intros: closed("The items of the list have the state") } satisfies Kinds<keyof DocumentsReview>,
  documentItem: { built: DOCUMENTS, "needs-decision": DOCUMENTS, "not-built": DOCUMENTS } satisfies Kinds<RequestedItem["state"]>,
  documentReason: { "no-match": DOCUMENTS, "part-only": DOCUMENTS, "not-used": DOCUMENTS, wording: DOCUMENTS, off: DOCUMENTS, "left-out": closed("The person left it out"), times: DOCUMENTS, rules: DOCUMENTS } satisfies Kinds<RequestReason>,
};

it("has a fact or a reason for each kind that the build can give", () => {
  const names = new Set(FACTS.map(([name]) => name));
  const entries = Object.entries(KINDS).flatMap(([group, kinds]) => Object.entries<Entry>(kinds).map(([kind, entry]) => [`${group}: ${kind}`, entry] as const));
  expect(entries.filter(([, entry]) => ("fact" in entry ? !names.has(entry.fact) : entry.closed === "")).map(([name]) => name)).toEqual([]);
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
