// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { deferred, type FakeFetch } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { REPLIES, SPEC, modelFailure, planReply, sectionReply, specAct, addPage, addQuestion, type ActBody } from "../../../test/spec-build";
import { buildIds } from "../../domain/build/built-bundle";
import type { SpecContext } from "../../jobs/build/spec-context";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { NOT_COVERED_TEXT } from "./SpecNotCovered";
import { PAGE_TEXT } from "./SpecPageList";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SpecInContext } from "./SpecText";

// The build of a specification as artboards A03 and A04 (slice 19 Task 16, rows BU of design/DIFFERENCES.md). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel });
const box = () => status().closest(".banner")!;
const pages = () => screen.getByRole("list", { name: PAGE_TEXT.list });
const lineOf = (title: string) => within(pages()).getByRole("button", { name: new RegExp(`^${title} `) });
const isOpen = (title: string) => lineOf(title).getAttribute("aria-expanded") === "true";
const missing = () => within(screen.getByRole("list", { name: NOT_COVERED_TEXT.title })).getAllByRole("listitem").map(({ textContent }) => textContent ?? "");
const ended = () => waitFor(() => expect(status().textContent).toContain(SPEC_BUILD_TEXT.done));
const failFor = (...titles: string[]) => (body: ActBody) => (titles.includes(body.section.title) ? modelFailure(3046) : sectionReply(REPLIES[body.section.title]));

function show(api: FakeFetch, onContext?: (context: SpecContext | undefined) => void) {
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} }} jobs={buildJobs(api.fetch)} onSessionEnded={() => {}} onContext={onContext} />);
}
async function toPlan(api: FakeFetch, text = SPEC, onContext?: (context: SpecContext | undefined) => void) {
  show(api, onContext);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
  press(SPEC_PLAN_TEXT.make);
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
}
async function toBuild(api: FakeFetch, text?: string, onContext?: (context: SpecContext | undefined) => void) {
  await toPlan(api, text, onContext);
  press(SPEC_PLAN_TEXT.confirm);
}

it("shows one line for each page, and opens only the page that needs the person", async () => {
  await toBuild(specAct());
  await ended();
  // The model says that it did not build a part of section 2.
  await waitFor(() => expect(isOpen("Premises")).toBe(true));
  expect(lineOf("Premises").textContent).toMatch(/2 sections, 1 question, 3 columns.*3 open points$/);
  expect(isOpen("Client Details")).toBe(false);
  expect(lineOf("Client Details").textContent).toMatch(/1 section, \d+ questions?.*1 open point$/);
  expect(screen.queryByRole("listitem", { name: "1. Proposer" })).toBeNull();
  press(/^Client Details /);
  expect(screen.getByRole("listitem", { name: "1. Proposer" })).toBeTruthy();
  expect(screen.getByRole("table", { name: "Questions of Client Details" })).toBeTruthy();
});

it("keeps the choice of the person while results arrive, and opens no page during the run", async () => {
  const wait = deferred<Response>();
  await toBuild(specAct({ section: (body) => (body.section.title === "1. Proposer" ? modelFailure(3046) : body.section.title === "3. Heating" ? (wait.promise as unknown as Response) : sectionReply(REPLIES[body.section.title])) }));
  await waitFor(() => expect(lineOf("Client Details").textContent).toContain("1 failed"));
  expect([isOpen("Client Details"), isOpen("Premises")]).toEqual([false, false]);
  press(/^Client Details /);
  press(/^Client Details /);
  wait.resolve(sectionReply(REPLIES["3. Heating"]));
  await ended();
  expect(isOpen("Client Details")).toBe(false);
});

it("asks for the reason only after the first button, and keeps the typed words when the page closes", async () => {
  await toBuild(specAct({ section: failFor("1. Proposer") }));
  await ended();
  await waitFor(() => expect(isOpen("Client Details")).toBe(true));
  expect(screen.queryByRole("textbox", { name: "Reason not to build 1. Proposer" })).toBeNull();
  press("Do not build: 1. Proposer");
  const reason = screen.getByRole<HTMLInputElement>("textbox", { name: "Reason not to build 1. Proposer" });
  expect(document.activeElement).toBe(reason);
  fireEvent.change(reason, { target: { value: "Another system" } });
  press(/^Client Details /);
  press(/^Client Details /);
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Reason not to build 1. Proposer" }).value).toBe("Another system");
});

it("lists first in Action what the build did not cover, and the state is amber and never green", async () => {
  await toBuild(specAct({ section: failFor("1. Proposer") }));
  importWithNoRules();
  await ended();
  expect(box().className).toContain("banner--stop");
  expect(missing().find((text) => text.startsWith("1. Proposer"))).toContain(NOT_COVERED_TEXT.blocks);
  const action = screen.getByRole("region", { name: "Action" });
  expect(within(action).getAllByRole("region")[0]).toBe(screen.getByRole("region", { name: NOT_COVERED_TEXT.title }));
  // The person closes the page. The link opens it again and goes to the section.
  press(/^Client Details /);
  press(NOT_COVERED_TEXT.toSection("1. Proposer"));
  expect(isOpen("Client Details")).toBe(true);
  expect(document.activeElement?.textContent).toBe("1. Proposer");
  press("Do not build: 1. Proposer");
  fireEvent.change(screen.getByRole("textbox", { name: "Reason not to build 1. Proposer" }), { target: { value: "Another system" } });
  fireEvent.submit(screen.getByRole("textbox", { name: "Reason not to build 1. Proposer" }).closest("form")!);
  await waitFor(() => expect(box().className).toContain("banner--unknown-outcome"));
  expect(missing().find((text) => text.startsWith("1. Proposer"))).toContain("Your reason: Another system");
});

it("names the file and the state in the title, and says ready to import only when nothing blocks", async () => {
  await toBuild(specAct({ section: failFor("1. Proposer") }));
  await ended();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Build from synth\.txt: not complete$/);
  const strip = () => screen.getByRole("heading", { level: 1 }).parentElement!.textContent;
  expect(strip()).toContain("blocked");
  expect(strip()).not.toContain("ready to import");
  cleanup();
  await toBuild(specAct());
  importWithNoRules();
  await ended();
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Build from synth\.txt: ready to import/));
});

it("shows a bar and Stop build while it builds, and says that the finished sections stay", async () => {
  const wait = deferred<Response>();
  await toBuild(specAct({ section: (body) => (body.section.title === "3. Heating" ? (wait.promise as unknown as Response) : sectionReply(REPLIES[body.section.title])) }));
  await waitFor(() => expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("66"));
  expect(button(SPEC_BUILD_TEXT.stopBuild)).toBeTruthy();
  expect(screen.getByText(SPEC_BUILD_TEXT.stopKeeps)).toBeTruthy();
  expect(screen.getByText("1 built, 1 built in part, 1 in progress")).toBeTruthy();
});

it("goes from the status to the Confirm of the plan, and folds the sections on no page to a line with their count", async () => {
  await toPlan(specAct());
  press(SPEC_PLAN_TEXT.toConfirm);
  expect(document.activeElement).toBe(button(SPEC_PLAN_TEXT.confirm));
  expect(screen.queryByRole("list", { name: SPEC_PLAN_TEXT.notUsed })).toBeNull();
  press(`Open ${SPEC_PLAN_TEXT.notUsedLabel(1)}`);
  expect(screen.getByRole("list", { name: SPEC_PLAN_TEXT.notUsed })).toBeTruthy();
});

it("gives Context the sections with their state, and opens the text of a section there", async () => {
  const given: (SpecContext | undefined)[] = [];
  await toBuild(specAct({ section: failFor("1. Proposer") }), SPEC, (context) => void given.push(context));
  await ended();
  await waitFor(() => expect(isOpen("Client Details")).toBe(true));
  press("Open the text of 1. Proposer");
  const context = given.at(-1)!;
  expect(context.open?.sectionId).toBe("section-1");
  expect(context.states.get("section-1")).toBe("failed");
  cleanup();
  render(<SpecInContext context={context} />);
  expect(screen.getByRole("region", { name: "Text of 1. Proposer" }).textContent).toBe(context.sections[0]!.text);
  expect(screen.getByRole("button", { name: /^4\. Notes for the team/ }).textContent).toContain("No question");
});

it("keeps the content of 40 closed pages out of the page", async () => {
  const titles = Array.from({ length: 40 }, (_one, index) => `${index + 1}. Subject ${index + 1}`);
  const text = titles.map((title) => `${title}\nAsk the value of ${title.replace(/^\d+\. /, "")}.\n`).join("");
  const plan = { pages: titles.map((title, index) => ({ title: `Page ${title.replace(/^\d+\. /, "")}`, sectionIds: [`section-${index + 1}`] })), notUsed: [] };
  const section = ({ section: { title } }: ActBody) => {
    const name = title.replace(/^\d+\. /, "");
    const id = name.replace(" ", "");
    return sectionReply({ operations: [addPage(`P${id}`, `Page ${name}`), addQuestion(`P${id}`, id, { text: `Value of ${name}` })], notBuilt: null });
  };
  await toBuild(specAct({ plan: () => planReply(plan), section }), text);
  await ended();
  const lines = pages().querySelectorAll("[data-page]");
  expect(lines.length).toBeGreaterThanOrEqual(40);
  expect([...lines].filter((line) => line.getAttribute("aria-expanded") === "true")).toEqual([]);
  expect(pages().querySelectorAll("table, .mapping-row")).toHaveLength(0);
}, 30_000);
