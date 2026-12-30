// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { NO_CALLS, noHandOver } from "../../../test/build-hand-over";
import { readActurisWorkbook, type ActurisSource } from "../../domain/build/acturis-read";
import { readWorkbook } from "../../domain/build/xlsx";
import { ActurisReadView, BUILD_TEXT, BuildPanel } from "./BuildPanel";

// Slice 11 Task 7: the read view of an Acturis workbook. The browser reads the file. Nothing leaves the browser and
// nothing goes to browser storage. The two Acturis workbooks are the approved fixtures (CLAUDE.md, Data rules). The
// other sources are synthetic. vitest runs from ss-assist-app/, so a fixture path is relative to it.

const PROPERTY_OWNERS = resolve("test/fixtures/acturis/Property Owners.xlsx");
const COMMERCIAL_COMBINED = resolve("test/fixtures/acturis/Commercial Combined Package.xlsx");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function sourceOf(bytes: Uint8Array): ActurisSource {
  const workbook = readWorkbook(bytes);
  if (!workbook.ok) throw new Error(workbook.reason);
  const read = readActurisWorkbook(workbook.workbook);
  if (!read.ok) throw new Error(read.reason);
  return read.source;
}

function drop(bytes: Uint8Array, name: string) {
  fireEvent.change(screen.getByLabelText("Source workbook"), { target: { files: [new File([bytes.slice()], name)] } });
}

function cellsOf(sheet: string): string[] {
  const table = screen.getByRole("table", { name: "Rows of the workbook" });
  const header = within(table).getByRole("rowheader", { name: sheet });
  const row = header.closest("tr");
  if (!row) throw new Error("no row");
  return within(row).getAllByRole("cell").map((cell) => cell.textContent ?? "");
}

describe("The read view of an Acturis workbook", () => {
  it("shows the counts, the product, and the parts of Property Owners, and sends and stores nothing", async () => {
    const bytes = new Uint8Array(readFileSync(PROPERTY_OWNERS));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    expect(screen.getByRole("heading", { name: BUILD_TEXT.title })).toBeTruthy();
    drop(bytes, "Property Owners.xlsx");
    await screen.findByRole("heading", { name: BUILD_TEXT.readTitle });

    expect(cellsOf("Risk capture")).toEqual(["190", "190", "0", "0"]);
    expect(cellsOf("Risk capture with answers")).toEqual(["3,402", "3,402", "0", "0"]);
    expect(screen.getByText(BUILD_TEXT.complete)).toBeTruthy();
    expect(screen.getByText(BUILD_TEXT.noFailed)).toBeTruthy();

    const source = sourceOf(bytes);
    const product = within(screen.getByRole("group", { name: "Product" }));
    expect(product.getByText(source.cover.category!)).toBeTruthy();
    expect(product.getByText(source.cover.policyType!)).toBeTruthy();
    expect(product.getByText(source.cover.productTarget!)).toBeTruthy();

    // The tree shows each top part, and a part with its repeat limits.
    const parts = within(screen.getByRole("list", { name: "Parts" }));
    const topParts = [...new Set(source.units.map((unit) => unit.partPath[0]!))];
    for (const name of topParts) expect(parts.getAllByText(name).length).toBeGreaterThan(0);
    expect(parts.getAllByText(/Repeats 0 to 280|Repeats 1 to 280/).length).toBeGreaterThan(0);

    // A long list shows its answer count, not each answer.
    const longest = [...source.units].sort((a, b) => b.answers.length - a.answers.length)[0]!;
    expect(longest.answers.length).toBeGreaterThan(50);
    expect(parts.getAllByText(`${longest.answers.length.toLocaleString("en-GB")} answers`).length).toBeGreaterThan(0);
    const names = new Set(source.units.flatMap((unit) => [unit.question, ...unit.partPath]));
    const answer = longest.answers.find((text) => !names.has(text))!;
    expect(screen.queryByText(answer)).toBeNull();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  }, 30000);

  it("shows the result of the defaults below the read, keeps a change in memory only, and drops it for a new workbook", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const bytes = new Uint8Array(readFileSync(PROPERTY_OWNERS));
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(bytes, "Property Owners.xlsx");
    await screen.findByRole("heading", { name: "Choices" });
    expect(screen.getByText("built with the defaults")).toBeTruthy();
    const drops = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Choice for Short drop-downs" });
    fireEvent.change(drops(), { target: { value: "drop-down" } });
    expect(drops().value).toBe("drop-down");
    expect(screen.getByText("built with 1 change")).toBeTruthy();
    expect(setItem).not.toHaveBeenCalled();
    drop(bytes, "Property Owners.xlsx");
    leaveWork();
    await screen.findByText("built with the defaults");
    expect(drops().value).toBe("text");
  }, 30000);

  it("shows the counts of Commercial Combined", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(new Uint8Array(readFileSync(COMMERCIAL_COMBINED)), "Commercial Combined Package.xlsx");
    await screen.findByRole("heading", { name: BUILD_TEXT.readTitle }, { timeout: 15000 });
    expect(cellsOf("Risk capture")).toEqual(["338", "338", "0", "0"]);
    expect(cellsOf("Risk capture with answers")).toEqual(["29,199", "29,199", "0", "0"]);
  }, 30000);

  it("gives the reason when the file is not a workbook", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(strToU8("not a workbook"), "notes.xlsx");
    expect((await screen.findByRole("alert")).textContent).toMatch(/zip|workbook/i);
    expect(screen.queryByRole("heading", { name: BUILD_TEXT.readTitle })).toBeNull();
  });

  it("gives the reason when the workbook has no answers sheet", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(onlyRiskCapture(), "partial.xlsx");
    expect((await screen.findByRole("alert")).textContent).toBe('The workbook has no "Risk capture with answers" sheet.');
  });

  it("keeps the last read when a later file is refused, and shows the reason", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(new Uint8Array(readFileSync(PROPERTY_OWNERS)), "Property Owners.xlsx");
    await screen.findByRole("heading", { name: BUILD_TEXT.readTitle });
    drop(strToU8("x"), "other.xlsx");
    expect((await screen.findByRole("alert")).textContent).toContain(BUILD_TEXT.kept);
    expect(screen.getByRole("heading", { name: BUILD_TEXT.readTitle })).toBeTruthy();
  }, 30000);

  it("reads only the first file of a drop of more than one, and says so", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    const first = new File([new Uint8Array(readFileSync(PROPERTY_OWNERS))], "Property Owners.xlsx");
    const second = new File([strToU8("x")], "other.xlsx");
    fireEvent.drop(screen.getByRole("group", { name: "Source file drop" }), { dataTransfer: { files: [first, second] } });
    await screen.findByRole("heading", { name: BUILD_TEXT.readTitle });
    expect(screen.getByText(BUILD_TEXT.firstOnly)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  }, 30000);

  it("gives no note for a drop of one file", async () => {
    render(<BuildPanel handOver={noHandOver()} {...NO_CALLS} />);
    drop(new Uint8Array(readFileSync(PROPERTY_OWNERS)), "Property Owners.xlsx");
    await screen.findByRole("heading", { name: BUILD_TEXT.readTitle });
    expect(screen.queryByText(BUILD_TEXT.firstOnly)).toBeNull();
  }, 30000);
});

describe("ActurisReadView", () => {
  it("lists each failed row with its reason, and the problems of a row account that is not complete", () => {
    const source: ActurisSource = {
      cover: { category: null, policyType: null, productTarget: null },
      units: [],
      failed: [
        { id: "risk-capture:2", sheet: "risk-capture", questionRow: 2, answerRows: [2], code: "no-part", reason: "The row has no part.", part: "", question: "Floor area", partPath: [], triggers: [] },
        { id: "with-answers:9", sheet: "with-answers", questionRow: null, answerRows: [9, 10], code: "orphan-answer-rows", reason: "These answer rows match no row.", part: "Premises", question: "Roof", partPath: [], triggers: [] },
      ],
      blank: [],
      // One question row more than the places hold, so the row account is not complete.
      counts: { questionRows: 2, answerRows: 3 },
    };
    render(<ActurisReadView source={source} />);
    const failed = within(screen.getByRole("list", { name: "Failed rows" }));
    expect(failed.getByText("The row has no part.")).toBeTruthy();
    expect(failed.getByText("These answer rows match no row.")).toBeTruthy();
    expect(failed.getByText(/risk-capture:2/)).toBeTruthy();
    expect(failed.getByText(/Premises/)).toBeTruthy();
    expect(screen.getAllByText(BUILD_TEXT.notOnCover).length).toBe(3);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain('Assist has a fault: the sheet "Risk capture" has 2 rows, but Assist counted 1.');
    expect(screen.queryByText(BUILD_TEXT.complete)).toBeNull();
  });
});

// A workbook with a "Risk capture" sheet only.
function onlyRiskCapture(): Uint8Array {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "_rels/.rels": strToU8(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Risk capture" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="${main}"><sheetData/></worksheet>`),
  });
}
