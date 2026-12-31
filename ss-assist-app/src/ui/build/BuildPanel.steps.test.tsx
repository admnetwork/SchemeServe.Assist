// @vitest-environment jsdom
import { expectSteadyMark } from "../../../test/drag";
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { makeUnits, type UnitFields } from "../../../test/acturis-units";
import { NO_CALLS, noHandOver } from "../../../test/build-hand-over";
import type * as ResultModule from "../../domain/build/acturis-result";
import type { BuildChoices } from "../../domain/build/choices";
import type { ActurisSource, FailedUnit } from "../../domain/build/units";
import { BUILD_TEXT, BuildPanel } from "./BuildPanel";
import { MULTI_PAGE_TEXT } from "./MultiPageStep";
import { OUTCOME_TEXT } from "./BuildOutcome";
import type * as ReadModule from "../../jobs/build/read-view";

// The steps of the build panel with synthetic sources (slice 11 Task 25). The mocks give the source of a file by its name,
// count the reads of the parts, and make the build stop for a chosen value of the choices.

const mocks = vi.hoisted(() => ({ sources: [] as unknown[], stopsFor: (_: unknown): boolean => false, trees: 0 }));

vi.mock("../../jobs/build/read-view", async (load) => {
  const real = await load<typeof ReadModule>();
  return {
    ...real,
    readSourceBytes: () => ({ ok: true, source: mocks.sources.shift() }),
    partTree: (...args: Parameters<typeof real.partTree>) => {
      mocks.trees += 1;
      return real.partTree(...args);
    },
  };
});

vi.mock("../../domain/build/acturis-result", async (load) => {
  const real = await load<typeof ResultModule>();
  return {
    ...real,
    acturisResult: (input: Parameters<typeof real.acturisResult>[0]) => {
      if (mocks.stopsFor(input.choices)) throw new Error("a fault of the build");
      return real.acturisResult(input);
    },
  };
});

afterEach(() => {
  cleanup();
  mocks.sources = [];
  mocks.stopsFor = () => false;
  mocks.trees = 0;
});

const ROWS: UnitFields[] = [{ question: "Kind", type: "Drop Down", answers: ["A", "B", "C"] }, { question: "Sum", type: "Currency 0.dp" }, { part: ["Staff"], max: 3, question: "Role" }];

function sourceOf(rows: UnitFields[], failed: FailedUnit[] = []): ActurisSource {
  const units = makeUnits(...rows);
  return { cover: { category: null, policyType: null, productTarget: null }, units, failed, blank: [], counts: { questionRows: units.length + failed.length, answerRows: units.flatMap((unit) => unit.answerRows).length } };
}

async function load(source: ActurisSource) {
  mocks.sources.push(source);
  fireEvent.change(screen.getByLabelText("Source workbook"), { target: { files: [new File(["x"], "x.xlsx")] } });
  await screen.findByText(/^\d+ units? read$/);
}

const select = (name: string) => screen.getByRole<HTMLSelectElement>("combobox", { name });
const pick = (name: string, value: string) => fireEvent.change(select(name), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("a build that stops because of a fault of Assist", () => {
  it("keeps the last good view, and one action sets the last change back", async () => {
    render(<StrictMode><BuildPanel handOver={noHandOver()} {...NO_CALLS} /></StrictMode>);
    await load(sourceOf(ROWS));
    pick("Choice for Currency outside a MultiPage", "money");
    expect(screen.getByText("built with 1 change")).toBeTruthy();
    mocks.stopsFor = (choices) => (choices as BuildChoices).groups["short-drop-down"] === "drop-down";
    pick("Choice for Short drop-downs", "drop-down");
    expect(screen.getByRole("alert").textContent).toContain(BUILD_TEXT.stopped);
    expect(screen.getByText("stopped")).toBeTruthy();
    expect([select("Choice for Currency outside a MultiPage").value, select("Choice for Short drop-downs").value]).toEqual(["money", "text"]);
    press(BUILD_TEXT.undo);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("built with 1 change")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("status", { name: "Result of the choices" }));
  });

  it("does not say that the import can go on while the build is stopped", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    await load(sourceOf(ROWS));
    expect(screen.getAllByText(/Nothing blocks the import\./)).toHaveLength(2);
    mocks.stopsFor = (choices) => (choices as BuildChoices).groups["short-drop-down"] === "drop-down";
    pick("Choice for Short drop-downs", "drop-down");
    expect(screen.queryAllByText(/Nothing blocks the import\./)).toHaveLength(0);
    press(BUILD_TEXT.undo);
    expect(screen.getAllByText(/Nothing blocks the import\./)).toHaveLength(2);
  });

  it("goes on from the last good build when the person makes another change", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    await load(sourceOf(ROWS));
    mocks.stopsFor = (choices) => (choices as BuildChoices).groups["short-drop-down"] === "drop-down";
    pick("Choice for Short drop-downs", "drop-down");
    pick("Choice for Currency outside a MultiPage", "money");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("built with 1 change")).toBeTruthy();
  });

  it("says so when the build with the defaults stops, and gives no action", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    mocks.stopsFor = () => true;
    await load(sourceOf(ROWS));
    expect(screen.getByRole("alert").textContent).toBe(BUILD_TEXT.stoppedDefaults);
    expect(screen.queryByRole("button", { name: BUILD_TEXT.undo })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Choices" })).toBeNull();
  });
});

describe("a new workbook", () => {
  it("starts with closed lists, with no accepted suggestion, and with no choice, also when it is the first one again", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    const [first, second] = [sourceOf(ROWS), sourceOf(ROWS)];
    await load(first);
    press("Open the questions of Short drop-downs");
    press(MULTI_PAGE_TEXT.accept);
    pick("Choice for Short drop-downs", "drop-down");
    expect(screen.getAllByText(MULTI_PAGE_TEXT.accepted)).toHaveLength(3);
    for (const source of [second, first]) {
      await load(source);
      // Only the first workbook has a change.
      if (source === second) leaveWork();
      expect(await screen.findByText("built with the defaults")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Open the questions of Short drop-downs" })).toBeTruthy();
      expect(screen.queryByText(MULTI_PAGE_TEXT.accepted)).toBeNull();
      expect(select("Choice for Short drop-downs").value).toBe("text");
    }
  });
});

it("keeps a failed row in the list after the person marks it, and shows its triggers only on request", async () => {
  const triggers = Array.from({ length: 1178 }, (_, index) => `Trade = Synth ${index}`);
  const refused: FailedUnit = { id: "risk-capture:50", sheet: "risk-capture", questionRow: 50, answerRows: [], code: "answer-type", reason: "The type is unknown.", part: "Money", question: "Total", partPath: ["Synth Product", "Money"], triggers };
  render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
  await load(sourceOf(ROWS, [refused]));
  const list = () => within(screen.getByRole("list", { name: OUTCOME_TEXT.failed }));
  const name = 'Money / Total / row 50 of the sheet "Risk capture"';
  expect(list().getByText(OUTCOME_TEXT.triggers(1178))).toBeTruthy();
  expect(list().queryByText(/Synth 7/)).toBeNull();
  const reason = screen.getByRole("textbox", { name: `Reason not to build ${name}` });
  fireEvent.change(reason, { target: { value: "Not needed." } });
  fireEvent.submit(reason);
  expect(list().getByText("Reason: Not needed.")).toBeTruthy();
  press(`Open the triggers of ${name}`);
  expect(list().getAllByText(/^Trade = Synth/)).toHaveLength(1178);
});

it("does not read the parts of the workbook again for a choice or a drag", async () => {
  render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
  await load(sourceOf(ROWS));
  await screen.findByRole("heading", { name: "Choices" });
  const before = mocks.trees;
  pick("Choice for Short drop-downs", "drop-down");
  fireEvent.dragEnter(screen.getByRole("group", { name: "Source file drop" }));
  fireEvent.dragLeave(screen.getByRole("group", { name: "Source file drop" }));
  expect(mocks.trees).toBe(before);
});

it("keeps the mark of the drop zone while the person drags over the elements in it", () => {
  render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
  expectSteadyMark(screen.getByRole("group", { name: "Source file drop" }));
});
