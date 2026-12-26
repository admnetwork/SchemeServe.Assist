import { expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, kennel, rows } from "../../../test/spec-kennel";
import { compareBuild } from "./spec-compare";

// A section can ask for a table inside the rows of another table, such as the claims of each pen. SchemeServe has no table in a
// table, so the build has one column for it. All values are synthetic.

const ROWS = rows("K1 | Pen name | Text | Yes | ", "K2 | Pen size | Number | Yes | ", "K3 | Heating cost | Money | Conditional | Required where heating selected", "K4 | Is the pen covered by a roof? | Yes/No | Yes | ", "K5 | Repair details | Table | Conditional | Date and cost");
const pens = (roofText: string, last: ReturnType<typeof item>[]) =>
  kennel({ operations: [addTable("PageKennel", "Pens", [], { text: "Pens", columns: [item("Name", { text: "Pen name" }), item("Size", { text: "Pen size", controlType: "Number" }), item("Heating", { text: "Heating cost", controlType: "Money" }), item("RoofYN", { text: roofText, controlType: "YesNo" }), ...last] })] });
const REPAIRS = item("Repairs", { text: "Repair details", controlType: "TextArea" });

it("keeps the certain matches of a table when one column has other words and the inner table is a column", () => {
  const [section] = compareBuild(checklistOf(ROWS), pens("Does a roof cover the pen?", [REPAIRS]));
  expect(section!.matches.map(({ name }) => name)).toEqual(expect.arrayContaining(["Pens_Name", "Pens_Size", "Pens_Heating", "Pens_Repairs"]));
  expect(section!.faults).toContainEqual(expect.objectContaining({ kind: "condition", why: "none", name: "Pens_Heating" }));
});

it("keeps the certain matches of the rows before a table that the build does not have", () => {
  const [section] = compareBuild(checklistOf(ROWS), pens("Does a roof cover the pen?", []));
  expect(section!.matches.map(({ name }) => name)).toEqual(["Pens_Name", "Pens_Size", "Pens_Heating"]);
  expect(section!.faults).toContainEqual(expect.objectContaining({ kind: "missing", text: "Repair details" }));
});

it("has only doubts when the table that the section asks for is a column of another table", () => {
  const body = rows("V1 | Vehicles | Table | Yes | ", "V2 | Make | Text | Yes | ", "V3 | Model | Text | Yes | ", "V4 | Year | Number | Yes | ");
  const optional = { required: false };
  const trailers = addTable("PageKennel", "Trailers", [], { text: "Trailers", columns: [item("Make", { text: "Make", ...optional }), item("Model", { text: "Model", ...optional }), item("Year", { text: "Year", controlType: "Number", ...optional }), item("Weight", { text: "Weight", controlType: "Number", ...optional })] });
  const drivers = addTable("PageKennel", "Drivers", [], { text: "Drivers", columns: [item("Name", { text: "Driver name" }), item("Licence", { text: "Licence number" }), item("Vehicles", { text: "Vehicles" })] });
  const [section] = compareBuild(checklistOf(body), kennel({ operations: [trailers, drivers] }));
  expect(section!.matches).toEqual([]);
});
