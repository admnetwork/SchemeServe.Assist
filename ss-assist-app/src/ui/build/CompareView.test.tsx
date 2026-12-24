// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeUnits } from "../../../test/acturis-units";
import { NO_CALLS, noHandOver } from "../../../test/build-hand-over";
import { changedJson } from "../../../test/bundle";
import { column, largeSearchSet, question, setWithPages } from "../../../test/question-set-builder";
import { referenceBundle, zipOf } from "../../../test/reference-bundle";
import { PLAN, REPLIES, SPEC, modelFailure, planReply, sectionReply, specAct } from "../../../test/spec-build";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { Question, QuestionSet } from "../../domain/question-set/types";
import { BuildPanel } from "./BuildPanel";
import { COMPARE_TEXT, CompareView, type CurrentBuild } from "./CompareView";
import { STEP_TEXT } from "./HandOverStep";
import type * as ReadModule from "./read-view";
import { REFERENCE_TEXT } from "./ReferenceStep";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The compare view (slice 11 Task 17). Synthetic sets only.

const mocks = vi.hoisted(() => ({ source: undefined as unknown }));
vi.mock("./read-view", async (load) => ({ ...(await load<typeof ReadModule>()), readSourceBytes: () => ({ ok: true, source: mocks.source }) }));

// The default wait is 1 s, and a bundle takes longer at a high machine load. The test timeout is 5 s.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const q = (formName: string, text: string, fields: Partial<Question> = {}): Question => ({ ...question(formName), text, ...fields });

function titled(...pages: [title: string, questions: Question[]][]): QuestionSet {
  const set = setWithPages(...pages.map(([, questions]) => questions));
  return { ...set, questionPages: set.questionPages.map((page, index) => ({ ...page, pageTitle: pages[index][0] })) };
}

// One question for each result: exact, other fields, other type, and missing. One question matches by its text.
const FINISHED = titled(
  ["Premises", [q("Same", "Same question"), q("Req", "Required question", { required: true }), q("Kind", "Kind question"), q("OldName", "Moved name")]],
  ["Claims", [q("Lost", "Lost question")]],
);
const BUILT = titled(["Premises", [q("Same", "Same question"), q("Req", "Required question", { required: false }), q("Kind", "Kind question", { controlType: "Date" }), q("NewName", "Moved name")]], ["Losses", [q("Added", "Added question")]]);

const current = (set: QuestionSet, fields: Partial<CurrentBuild> = {}): CurrentBuild => ({ set, file: "Synth.xlsx", state: "Synthetic state.", ...fields });

async function filesOf(options: Parameters<typeof referenceBundle>[0], change?: (files: Map<string, Uint8Array>) => void): Promise<File[]> {
  const bundle = await referenceBundle(options);
  if (change === undefined) return [new File([(await zipOf(bundle)) as BlobPart], "finished.zip")];
  change(bundle.files);
  return [...bundle.files].map(([name, bytes]) => new File([bytes as BlobPart], name));
}

const load = (label: string, files: File[]) => fireEvent.change(screen.getByLabelText(label), { target: { files } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const summary = () => screen.getByRole("status", { name: COMPARE_TEXT.resultLabel }).textContent ?? "";
const noCompare = () => expect(screen.queryByRole("status", { name: COMPARE_TEXT.resultLabel })).toBeNull();
const compared = () => screen.findByRole("status", { name: COMPARE_TEXT.resultLabel });
const filters = () => within(screen.getByRole("group", { name: COMPARE_TEXT.filter })).getAllByRole("button").map((item) => item.textContent);
const counts = (row: string) => within(within(screen.getByRole("table", { name: COMPARE_TEXT.counts })).getByRole("row", { name: new RegExp(`^${row} \\d`) })).getAllByRole("cell").map((cell) => cell.textContent);
const line = (text: string) => screen.getByText(text).closest("tr")!.textContent ?? "";

async function open(finished: QuestionSet = FINISHED, built: QuestionSet = BUILT, options: Parameters<typeof referenceBundle>[0] = {}) {
  const view = render(<CompareView build={current(built)} />);
  load(COMPARE_TEXT.finishedInput, await filesOf({ set: finished, ...options }));
  await compared();
  return view;
}

describe("the result", () => {
  it("shows the totals first, and each item in one count", async () => {
    await open();
    expect(filters()).toEqual(["All of the finished scheme 5", "Exact 1", "Other fields differ 2", "Other type 1", "Missing 1", "Only in the build 1"]);
    expect(summary()).toContain("5 questions and columns");
    expect(summary()).toContain("4 found");
    expect(summary()).toContain("1 missing");
    expect(counts("Pages")).toEqual(["2", "2"]);
    expect(counts("Questions")).toEqual(["5", "5"]);
    expect(counts("Columns")).toEqual(["0", "0"]);
    expect(screen.queryByText("Lost question")).toBeNull();
  });

  it("shows each question of a page with its result, when the person opens the page", async () => {
    await open();
    press(/Open the 4 items of Premises/);
    expect(line("Same question")).toContain(COMPARE_TEXT.results.exact);
    expect(line("Required question")).toMatch(/Other fields differ.*required/);
    expect(line("Kind question")).toMatch(/Other type.*Date/);
    expect(line("Moved name")).toMatch(/NewName/);
    expect(line("Moved name")).toContain(COMPARE_TEXT.byText);
  });

  it("filters by result", async () => {
    await open();
    press("Other type 1");
    expect(button("Other type 1").getAttribute("aria-pressed")).toBe("true");
    press(/Open the 1 item of Premises/);
    expect(screen.getByText("Kind question")).toBeTruthy();
    expect(screen.queryByText("Same question")).toBeNull();
    press("Only in the build 1");
    press(/Open the 1 item of Losses/);
    expect(line("Added question")).toContain("Added");
  });

  it("says at the missing list that a question of a renamed page can show as missing", async () => {
    await open();
    expect(screen.getByText(COMPARE_TEXT.missingNote)).toBeTruthy();
    press("Missing 1");
    expect(screen.getByText(COMPARE_TEXT.missingNote)).toBeTruthy();
    press("Exact 1");
    expect(screen.queryByText(COMPARE_TEXT.missingNote)).toBeNull();
  });

  it("shows the ids that the compare did not check, also for an exact question", async () => {
    const set = (id: string) => titled(["Premises", [q("Trade", "Trade question", { controlType: "FileLookup", fileLookup: id })]]);
    await open(set("812"), set("977"));
    press(/Open the 1 item of Premises/);
    expect(line("Trade question")).toContain(COMPARE_TEXT.results.exact);
    expect(line("Trade question")).toContain(COMPARE_TEXT.ids(["lookup"]));
    expect(screen.getByText(COMPARE_TEXT.idsNote(1))).toBeTruthy();
  });

  it("names the question of a column", async () => {
    const table = (name: string) => ({ ...question("Properties", "MultiPage", [{ ...column(name), text: "Use of the property" }]), text: "Your properties" });
    await open(titled(["Premises", [table("Use")]]), titled(["Premises", [table("Use")]]));
    expect(counts("Columns")).toEqual(["1", "1"]);
    press(/Open the 2 items of Premises/);
    expect(line("Use of the property")).toContain("Properties");
  });

  it("shows each page that is not counted, on both sides", async () => {
    const pages = titled(["Premises", [q("A", "A")]], ["Twice", [q("B", "B")]], ["No id", [q("C", "C")]]);
    const damaged = { ...pages, questionPages: pages.questionPages.map((page, index) => ({ ...page, questionPageId: index === 2 ? null : "Page1" })) } as QuestionSet;
    await open(FINISHED, damaged, { unmoved: [{ kind: "page", sourceId: 6, reason: "The page has no page id, so the bundle cannot name it." }] });
    expect(counts("Pages")).toEqual(["2", "1"]);
    expect(counts("Pages not counted")).toEqual(["1", "2"]);
    const finished = screen.getByRole("list", { name: COMPARE_TEXT.leftOut("finished scheme") });
    expect(finished.textContent).toContain("Page 7 of the set");
    const built = within(screen.getByRole("list", { name: COMPARE_TEXT.leftOut("built side") })).getAllByRole("listitem").map((item) => item.textContent);
    expect(built).toHaveLength(2);
    expect(built[0]).toMatch(/Page 2 of the set.*Page1.*same page id/);
    expect(built[1]).toMatch(/Page 3 of the set.*no page id/);
  });

  it("says that a risk group cut can show questions as missing", async () => {
    await open(FINISHED, BUILT, { cut: ["Buildings", "Contents"] });
    expect(screen.getByText(COMPARE_TEXT.cut("finished scheme", ["Buildings", "Contents"]))).toBeTruthy();
  });

  it("puts every item of a large set in a page group", async () => {
    const set = largeSearchSet();
    await open(set, set);
    const total = set.questionPages.flatMap((page) => page.questions).reduce((sum, item) => sum + 1 + item.columns.length, 0);
    const list = within(screen.getByRole("list", { name: COMPARE_TEXT.pages })).getAllByRole("listitem");
    expect(list).toHaveLength(60);
    expect(list.reduce((sum, item) => sum + Number(/Open the (\d+) items?/.exec(item.textContent ?? "")![1]), 0)).toBe(total);
    expect(screen.queryByRole("table", { name: /^Items of/ })).toBeNull();
    press(/items of Synthetic page 0 /);
    expect(within(screen.getByRole("table", { name: /^Items of Synthetic page 0/ })).getAllByRole("row")).toHaveLength(1 + 80 + 20 * 4);
  });
});

describe("the two sides", () => {
  it("does not mix the finished scheme with the reference scheme of the build", async () => {
    render(<CompareView build={current(BUILT)} />);
    expect(screen.getByText(COMPARE_TEXT.notReference)).toBeTruthy();
    noCompare();
  });

  it("shows the problems of a bundle that fails the check, and no compare", async () => {
    await open();
    load(COMPARE_TEXT.finishedInput, await filesOf({ set: FINISHED }, (files) => {
      const batch = [...files.keys()].find((name) => name.startsWith("question-set"))!;
      files.set(batch, changedJson(files.get(batch), (value) => void (value.extra = 1)));
    }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(COMPARE_TEXT.refused);
    expect(within(alert).getAllByRole("listitem")).toHaveLength(1);
    noCompare();
  });

  it("refuses a file that is not a bundle", async () => {
    render(<CompareView build={current(BUILT)} />);
    load(COMPARE_TEXT.finishedInput, [new File(["x"], "a.txt")]);
    expect((await screen.findByRole("alert")).textContent).toContain("Assist reads a zip");
    noCompare();
  });

  it("takes the export of the new scheme as the built side, and goes back to the current build", async () => {
    await open();
    load(COMPARE_TEXT.builtInput, await filesOf({ set: FINISHED }));
    await waitFor(() => expect(filters()[1]).toBe("Exact 5"));
    press(COMPARE_TEXT.useCurrent);
    expect(filters()[1]).toBe("Exact 1");
    expect(document.activeElement).toBe(button(COMPARE_TEXT.chooseBuilt));
  });

  it("compares two files when there is no current build", async () => {
    render(<CompareView build={undefined} />);
    load(COMPARE_TEXT.finishedInput, await filesOf({ set: FINISHED }));
    await screen.findByText(/^Finished scheme: /);
    noCompare();
    expect(screen.getByText(COMPARE_TEXT.noBuild)).toBeTruthy();
    load(COMPARE_TEXT.builtInput, await filesOf({ set: BUILT }));
    await compared();
    expect(filters()[4]).toBe("Missing 1");
  });

  it("follows the current build, and shows its state", async () => {
    const view = await open();
    expect(screen.getByText(/Synthetic state\./)).toBeTruthy();
    view.rerender(<CompareView build={current(FINISHED, { state: "Other state." })} />);
    expect(filters()[1]).toBe("Exact 5");
    expect(screen.getByText(/Other state\./)).toBeTruthy();
  });

  it("can use the reference scheme of the build, and keeps it when the build drops it", async () => {
    const reference = { set: FINISHED, source: { schemeName: "Synth Ref", bundleId: "b", schemeId: 1 }, exported: { environment: "labs", questionSetVersion: "saved", readAt: "2026-12-20T10:00:00.000Z" }, unmovedPages: [] } as unknown as LoadedReference;
    const view = render(<CompareView build={current(BUILT)} reference={reference} />);
    press(COMPARE_TEXT.useReference("Synth Ref"));
    expect(filters()[1]).toBe("Exact 1");
    view.rerender(<CompareView build={current(BUILT)} />);
    expect(filters()[1]).toBe("Exact 1");
  });

  it("uses the last file when two loads overlap", async () => {
    render(<CompareView build={current(BUILT)} />);
    const [slow] = await filesOf({ set: BUILT });
    const bytes = await slow.arrayBuffer();
    let release = () => {};
    slow.arrayBuffer = () => new Promise((resolve) => (release = () => resolve(bytes)));
    load(COMPARE_TEXT.finishedInput, [slow]);
    load(COMPARE_TEXT.finishedInput, await filesOf({ set: FINISHED }));
    await compared();
    await act(async () => release());
    expect(filters()[1]).toBe("Exact 1");
  });

  it("removes the finished scheme, and stores nothing", async () => {
    await open();
    press(COMPARE_TEXT.remove);
    noCompare();
    expect(document.activeElement).toBe(button(COMPARE_TEXT.chooseFinished));
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("in the build panel", () => {
  it("compares a workbook build, and changes nothing in the build", async () => {
    const units = makeUnits({ question: "Trade" }, { question: "Name" });
    mocks.source = { cover: { category: null, policyType: null, productTarget: null }, units, failed: [], blank: [], counts: { questionRows: units.length, answerRows: units.reduce((sum, unit) => sum + unit.answerRows.length, 0) } };
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    fireEvent.change(screen.getByLabelText("Source workbook"), { target: { files: [new File(["x"], "Synth.xlsx")] } });
    await screen.findByRole("heading", { name: STEP_TEXT.title });
    const status = () => screen.getByRole("status", { name: "Result of the choices" }).textContent;
    const before = status();
    load(COMPARE_TEXT.finishedInput, await filesOf({ set: FINISHED }));
    await compared();
    expect(status()).toBe(before);
    expect(screen.queryByRole("list", { name: "Reasons that block the import" })?.textContent).toBeUndefined();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
    expect(button(REFERENCE_TEXT.choose)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("compares a specification build that is not finished, with its state", async () => {
    const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === "2. Premises" ? modelFailure(3046) : sectionReply(REPLIES[body.section.title])) });
    render(<BuildPanel handOver={noHandOver()} send={api.fetch} onSessionEnded={() => {}} />);
    expect(screen.getByText(COMPARE_TEXT.noBuild)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([SPEC], "synth.txt")] } });
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
    load(COMPARE_TEXT.finishedInput, await filesOf({ set: FINISHED }));
    await compared();
    await waitFor(() => expect(screen.getByText(/^Current build: /).textContent).toMatch(/2 failed/));
    expect(api.calls).toHaveLength(4);
    expect(button(STEP_TEXT.import).disabled).toBe(true);
  });
});
