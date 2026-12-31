// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { deferred, type FakeFetch } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { SPEC, addPage, addQuestion, modelFailure, planReply, sectionReply, specAct, startsReply, REPLIES, type ActBody } from "../../../test/spec-build";
import { q, rows } from "../../../test/spec-kennel";
import { buildIds } from "../../domain/build/built-bundle";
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

type Tone = "working" | "stop" | "open" | "done";
const TONE_OF: Record<string, Tone> = { "spec-status--working": "working", "banner--stop": "stop", "banner--unknown-outcome": "open", "banner--all-done": "done" };
const toneOf = () => Object.entries(TONE_OF).find(([name]) => box().classList.contains(name))?.[1];
const stage = (name: string) => [...title().parentElement!.querySelectorAll("li")].find((one) => one.textContent?.includes(name))!;

type Case = { name: string; run: () => Promise<void>; tone: Tone; title: RegExp; act: RegExp; points: number };
const CASES: Case[] = [
  { name: "running", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? never() : own(body)) }), TWO); await waitFor(() => expect(pillOf("Client Details").textContent).toBe("In progress")); }, tone: "working", title: /: building 2 of 2$|: building, 1 of 2 complete$/, act: /building/, points: 4 },
  { name: "stopped in the sections", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? never() : own(body)) }), TWO); await waitFor(() => expect(pillOf("Client Details").textContent).toBe("In progress")); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "stop", title: /: not complete$/, act: /not complete/, points: 5 },
  { name: "stopped in the reading of the text", run: async () => { let calls = 0; await start(specAct({ plan: onOnePage, section: own, list: () => { calls += 1; return never(); } }), TWO); importWithNoRules(); await waitFor(() => expect(calls).toBeGreaterThan(0)); await waitFor(() => expect(status().textContent).toContain(SPEC_BUILD_TEXT.inProgress)); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "open", title: /: not complete$/, act: /not complete/, points: 3 },
  { name: "stopped in the correction", run: async () => { let calls = 0; await start(specAct({ plan: kennelPlan, section: kennel, correct: () => { calls += 1; return never(); } }), KENNEL); importWithNoRules(); await waitFor(() => expect(calls).toBe(1)); press(SPEC_BUILD_TEXT.stopBuild); }, tone: "open", title: /: not complete$/, act: /not complete/, points: 6 },
  { name: "failed", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => (body.section.title.includes("Fence") ? modelFailure(3046) : own(body)) }), TWO); importWithNoRules(); await ended(); }, tone: "stop", title: /: not complete$/, act: /not complete/, points: 4 },
  { name: "built in part", run: async () => { await start(specAct({ plan: onOnePage, section: (body) => sectionReply({ operations: [addQuestion("Page1", body.section.title.includes("Owner") ? "Own" : "Fence")], notBuilt: body.section.title.includes("Fence") ? "The gate is a rule." : null }) }), TWO); importWithNoRules(); await ended(); }, tone: "open", title: /: ready to import, 1 part not covered$/, act: /built, 1 part not covered/, points: 4 },
  { name: "a page with no question", run: async () => { await start(specAct({ plan: onTwoPages, section: own }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 1 open point$/, act: /built, 1 open point/, points: 1 },
  { name: "a section on no page", run: async () => { await start(specAct({ plan: () => planReply({ pages: [{ title: "Client Details", sectionIds: ["section-1"] }], notUsed: [{ sectionId: "section-2", reason: "It asks nothing." }] }), section: own }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "open", title: /: ready to import, 1 part not covered$/, act: /built, 1 part not covered/, points: 1 },
  { name: "open document texts", run: async () => { await start(specAct({ plan: onOnePage, section: own }), TWO); importWithNoRules(); await ended(); }, tone: "open", title: /: ready to import, 3 open points$/, act: /built, 3 open points/, points: 3 },
  { name: "all complete", run: async () => { await start(specAct({ plan: onOnePage, section: own }), TWO); importWithNoRules(); await ended(); leaveOutTexts(); }, tone: "done", title: /: ready to import$/, act: /built$/, points: 0 },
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

it("gives an open state to a planned page with no question", async () => {
  await start(specAct({ plan: onTwoPages, section: own }), TWO);
  await ended();
  expect(pillOf("Fences").textContent).toBe("No question");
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
  expect(openPoints()).toBe(3);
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
  await waitFor(() => expect(pillOf("Client Details").textContent).toBe("1 left out"));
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
