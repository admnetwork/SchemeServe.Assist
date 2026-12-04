import { describe, expect, it } from "vitest";
import { READ_TEXT, readEndorsementFile } from "./file";
import { LOAD_TEXT, reviewLoad, type LoadTarget, type RowEdit } from "./load";

// The review of an endorsement load: the checks of each section, the edits of the person, and coverage.
// Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 3. Synthetic data only.

const SCHEME_ID = 914_207;
const INSURER_A = 731_551;
const INSURER_B = 731_552;
const SOURCE_INSURER = 650_001;

const TARGET: LoadTarget = {
  library: [
    { identifier: "OLD01", insurerId: INSURER_A },
    { identifier: null, insurerId: 0 },
  ],
  insurers: [
    { id: INSURER_A, name: "Synth Mutual" },
    { id: INSURER_B, name: "Example Re" },
  ],
};

function section(identifier: string, title: string, type: string, insurer: string, wording = "Wording.") {
  return [`## ${identifier}: ${title}`, "", `- Type: ${type}`, `- Insurer: ${insurer}`, "", wording, ""].join("\n");
}

function file(...sections: string[]) {
  return ["# Endorsements", "", "- Format: SchemeServe Assist endorsements", "- Version: 1", "", ...sections].join("\n");
}

function review(text: string, target: LoadTarget = TARGET, edits: ReadonlyMap<string, RowEdit> = new Map()) {
  return reviewLoad(readEndorsementFile(text), target, edits);
}

describe("reviewLoad", () => {
  it("marks a new section built, with the insurer mapped by exact name, and Any insurer as 0", () => {
    const result = review(file(section("NEW01", "New one", "Conditions", "Synth Mutual"), section("NEW02", "Any one", "Memorandum", "Any insurer")));
    expect(result.rows.map((row) => [row.unitId, row.mark, row.state, row.insurer])).toEqual([
      ["section-1", "new", "built", { name: "Synth Mutual", id: INSURER_A }],
      ["section-2", "new", "built", { name: null, id: 0 }],
    ]);
    expect(result.toCreate).toEqual([
      { unitId: "section-1", identifier: "NEW01", title: "New one", type: "Conditions", insurerId: INSURER_A, body: "Wording." },
      { unitId: "section-2", identifier: "NEW02", title: "Any one", type: "Memorandum", insurerId: 0, body: "Wording." },
    ]);
    expect(result.coverage.counts).toEqual({ built: 2, merged: 0, "not-built": 0, failed: 0 });
    expect(result.ready).toBe(true);
  });

  it("marks a section whose identifier the scheme holds as exists, not built", () => {
    const result = review(file(section("OLD01", "Old one", "Conditions", "Synth Mutual")));
    expect(result.rows[0]).toMatchObject({ mark: "exists", state: "not-built", reasons: [LOAD_TEXT.exists] });
    expect(result.toCreate).toEqual([]);
    expect(result.coverage.counts["not-built"]).toBe(1);
    // Nothing to create, so the load is not ready, but nothing blocks it either.
    expect(result.ready).toBe(false);
    expect(result.coverage.blocked).toBe(false);
  });

  it("compares identifiers exactly, with case", () => {
    const result = review(file(section("old01", "Old one", "Conditions", "Synth Mutual")));
    expect(result.rows[0].mark).toBe("new");
  });

  it("fails each section of an identifier and insurer that the file holds twice", () => {
    const result = review(file(section("DUP01", "One", "Conditions", "Synth Mutual"), section("DUP01", "Two", "Conditions", "Synth Mutual"), section("NEW03", "Three", "Conditions", "Example Re")));
    expect(result.rows.map((row) => row.mark)).toEqual(["duplicate", "duplicate", "new"]);
    expect(result.rows[0].reasons).toEqual([LOAD_TEXT.duplicate("DUP01", 2)]);
    expect(result.coverage.counts.failed).toBe(2);
    expect(result.ready).toBe(false);
  });

  it("clears a duplicate when the person leaves one of the sections out", () => {
    const edits = new Map([["section-2", { leftOut: "Second copy." }]]);
    const result = review(file(section("DUP01", "One", "Conditions", "Synth Mutual"), section("DUP01", "Two", "Conditions", "Synth Mutual")), TARGET, edits);
    expect(result.rows.map((row) => [row.mark, row.state])).toEqual([
      ["new", "built"],
      ["left-out", "not-built"],
    ]);
    expect(result.rows[1].reasons).toEqual([LOAD_TEXT.leftOut("Second copy.")]);
    expect(result.ready).toBe(true);
  });

  it("does not fail a duplicate of an endorsement that exists on the scheme", () => {
    const result = review(file(section("OLD01", "One", "Conditions", "Synth Mutual"), section("OLD01", "Two", "Conditions", "Synth Mutual")));
    expect(result.rows.map((row) => row.mark)).toEqual(["exists", "exists"]);
  });

  it("keys exists by the identifier and the insurer: the same code for another insurer is new", () => {
    const result = review(file(section("OLD01", "One", "Conditions", "Synth Mutual"), section("OLD01", "Two", "Conditions", "Example Re"), section("OLD01", "Three", "Conditions", "Any insurer")));
    expect(result.rows.map((row) => row.mark)).toEqual(["exists", "new", "new"]);
    expect(result.toCreate.map((item) => item.insurerId)).toEqual([INSURER_B, 0]);
  });

  it("loads a panel export with one code for two insurers into a new scheme with no duplicate", () => {
    const empty: LoadTarget = { ...TARGET, library: [] };
    const result = review(file(section("PAN01", "Panel wording", "Conditions", "Synth Mutual"), section("PAN01", "Panel wording", "Conditions", "Example Re")), empty);
    expect(result.rows.map((row) => [row.mark, row.state])).toEqual([
      ["new", "built"],
      ["new", "built"],
    ]);
    expect(result.toCreate.map((item) => [item.identifier, item.insurerId])).toEqual([
      ["PAN01", INSURER_A],
      ["PAN01", INSURER_B],
    ]);
    expect(result.ready).toBe(true);
  });

  it("keys a duplicate by the insurer that the person chose", () => {
    const empty: LoadTarget = { ...TARGET, library: [] };
    const text = file(section("PAN01", "One", "Conditions", "Synth Mutual"), section("PAN01", "Two", "Conditions", "Example Re"));
    const result = review(text, empty, new Map([["section-2", { insurerId: INSURER_A }]]));
    expect(result.rows.map((row) => row.mark)).toEqual(["duplicate", "duplicate"]);
    const exists = review(file(section("OLD01", "One", "Conditions", "Example Re")), TARGET, new Map([["section-1", { insurerId: INSURER_A }]]));
    expect(exists.rows[0].mark).toBe("exists");
  });

  it("trims an edited identifier and title, so an exists row edited with a space stays exists", () => {
    const text = file(section("OLD01", "Old one", "Conditions", "Synth Mutual"));
    const result = review(text, TARGET, new Map([["section-1", { identifier: "OLD01 " }]]));
    expect(result.rows[0].mark).toBe("exists");
    const titled = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, new Map([["section-1", { identifier: " NEW09 ", title: "  New title " }]]));
    expect(titled.toCreate[0]).toMatchObject({ identifier: "NEW09", title: "New title" });
  });

  it("keeps the spaces of a title from the file", () => {
    const result = review(file(section("NEW01", " Spaced title ", "Conditions", "Synth Mutual")));
    expect(result.toCreate[0].title).toBe(" Spaced title ");
  });

  it("fails an insurer name that no insurer of the scheme has, and a name in another case", () => {
    const result = review(file(section("NEW01", "One", "Conditions", "Other Insurer"), section("NEW02", "Two", "Conditions", "synth mutual")));
    expect(result.rows.map((row) => [row.mark, row.state])).toEqual([
      ["unknown-insurer", "failed"],
      ["unknown-insurer", "failed"],
    ]);
    expect(result.rows[0].reasons).toEqual([LOAD_TEXT.unknownInsurer("Other Insurer")]);
    expect(result.rows[0].insurer).toEqual({ name: "Other Insurer", id: undefined });
  });

  it("fails an insurer name that two insurers of the scheme have", () => {
    const target = { ...TARGET, insurers: [...TARGET.insurers, { id: 731_553, name: "Synth Mutual" }] };
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), target);
    expect(result.rows[0]).toMatchObject({ mark: "unknown-insurer", state: "failed", reasons: [LOAD_TEXT.twoInsurers("Synth Mutual", 2)] });
  });

  it("fixes an unknown insurer when the person chooses an insurer of the scheme", () => {
    const edits = new Map([["section-1", { insurerId: INSURER_B }]]);
    const result = review(file(section("NEW01", "One", "Conditions", "Other Insurer")), TARGET, edits);
    expect(result.rows[0]).toMatchObject({ mark: "new", state: "built", insurer: { name: "Example Re", id: INSURER_B }, edited: true });
    expect(result.toCreate[0].insurerId).toBe(INSURER_B);
  });

  it("refuses an insurer edit that is not an insurer of the scheme", () => {
    const edits = new Map([["section-1", { insurerId: SOURCE_INSURER }]]);
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, edits);
    expect(result.rows[0]).toMatchObject({ mark: "invalid", state: "failed", reasons: [LOAD_TEXT.notSchemeInsurer] });
    expect(result.toCreate).toEqual([]);
  });

  it("applies a title, a type, and an identifier edit, and checks each with the rules of the file", () => {
    const good = new Map<string, RowEdit>([["section-1", { title: "New title", type: "memorandum", identifier: "NEW09" }]]);
    const ok = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, good);
    expect(ok.toCreate[0]).toMatchObject({ identifier: "NEW09", title: "New title", type: "Memorandum" });

    const bad = new Map<string, RowEdit>([["section-1", { title: " ", type: "Other", identifier: "X".repeat(26) }]]);
    const failed = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, bad);
    expect(failed.rows[0]).toMatchObject({ mark: "invalid", state: "failed" });
    expect(failed.rows[0].reasons).toEqual([READ_TEXT.identifierLength(26), READ_TEXT.noTitle, READ_TEXT.badType("Other")]);
  });

  it("fails a section with no wording, because Core requires a body, and leaves it out of the creates", () => {
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual", ""), section("NEW02", "Two", "Conditions", "Synth Mutual")));
    expect(result.rows[0]).toMatchObject({ state: "failed", reasons: [READ_TEXT.noWording] });
    expect(result.toCreate.map(({ identifier }) => identifier)).toEqual(["NEW02"]);
  });

  it("checks an identifier edit against the scheme and the file", () => {
    const edits = new Map<string, RowEdit>([["section-2", { identifier: "NEW01" }]]);
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual"), section("NEW02", "Two", "Conditions", "Synth Mutual")), TARGET, edits);
    expect(result.rows.map((row) => row.mark)).toEqual(["duplicate", "duplicate"]);
    const toOld = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, new Map([["section-1", { identifier: "OLD01" }]]));
    expect(toOld.rows[0].mark).toBe("exists");
  });

  it("fails an unreadable section with its reason, and only a leave-out changes it", () => {
    const text = file(section("NEW01", "One", "Conditions", "Synth Mutual"), section("BAD01", "Bad", "Other", "Synth Mutual"));
    const result = review(text, TARGET, new Map([["section-2", { type: "Conditions" }]]));
    expect(result.rows[1]).toMatchObject({ unitId: "section-2", mark: "unreadable", state: "failed", identifier: "BAD01", reasons: [READ_TEXT.badType("Other")] });
    expect(result.ready).toBe(false);
    const leftOut = review(text, TARGET, new Map([["section-2", { leftOut: "Not needed." }]]));
    expect(leftOut.rows[1]).toMatchObject({ mark: "left-out", state: "not-built" });
    expect(leftOut.ready).toBe(true);
  });

  it("fails a leave-out with no reason", () => {
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual")), TARGET, new Map([["section-1", { leftOut: "  " }]]));
    expect(result.rows[0]).toMatchObject({ mark: "invalid", state: "failed", reasons: [LOAD_TEXT.noLeaveReason] });
  });

  it("gives every section one state, and the total equals the section count", () => {
    const text = file(
      section("NEW01", "One", "Conditions", "Synth Mutual"),
      section("OLD01", "Old", "Conditions", "Synth Mutual"),
      section("DUP01", "Dup", "Conditions", "Synth Mutual"),
      section("DUP01", "Dup", "Conditions", "Synth Mutual"),
      section("NEW04", "Unknown", "Conditions", "Nobody"),
      "## : no identifier\n\n- Type: Conditions\n- Insurer: Any insurer\n",
    );
    const read = readEndorsementFile(text);
    const result = reviewLoad(read, TARGET, new Map());
    expect(result.rows).toHaveLength(read.sections.length);
    expect(result.coverage.total).toBe(read.sections.length);
    expect(result.coverage.counts).toEqual({ built: 1, merged: 0, "not-built": 1, failed: 4 });
    expect(result.coverage.errors).toEqual([]);
    for (const row of result.rows) expect(["built", "not-built", "failed"]).toContain(row.state);
  });

  it("warns on an automatic endorsement with no manual twin, where the scheme uses twins", () => {
    const withPair: LoadTarget = { ...TARGET, library: [
      { identifier: "SYN01A", insurerId: 0 },
      { identifier: "SYN01M", insurerId: 0 },
    ] };
    const result = review(file(section("SYN02A", "Auto", "Conditions", "Synth Mutual"), section("SYN03A", "Auto", "Conditions", "Synth Mutual"), section("SYN03M", "Manual", "Conditions", "Synth Mutual")), withPair);
    expect(result.rows.map((row) => row.warnings)).toEqual([[LOAD_TEXT.noTwin("SYN02A", "SYN02M")], [], []]);
    // A warning does not block.
    expect(result.ready).toBe(true);
  });

  it("finds the twin convention from a pair in the file too", () => {
    const result = review(file(section("SYN01A", "Auto", "Conditions", "Synth Mutual"), section("SYN01M", "Manual", "Conditions", "Synth Mutual"), section("SYN02A", "Auto", "Conditions", "Synth Mutual")));
    expect(result.rows[2].warnings).toEqual([LOAD_TEXT.noTwin("SYN02A", "SYN02M")]);
  });

  it("gives no twin warning where neither the scheme nor the file holds a twin pair", () => {
    const result = review(file(section("SYN02A", "Auto", "Conditions", "Synth Mutual")));
    expect(result.rows[0].warnings).toEqual([]);
  });

  it("shows the unusual HTML of a section as a warning", () => {
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual", '<table><tr><td class="x">Cell</td></tr></table>')));
    expect(result.rows[0].warnings).toEqual([LOAD_TEXT.unusualHtml(["the tag table", "the tag tr", "the tag td", "the attribute class"])]);
    expect(result.rows[0].state).toBe("built");
  });

  it("passes the problems of the file header through", () => {
    const text = file(section("NEW01", "One", "Conditions", "Synth Mutual")).replace("- Version: 1", "- Version: 2");
    expect(review(text).problems).toEqual([READ_TEXT.version("2")]);
  });

  it("puts only target ids in each endorsement to create", () => {
    const result = review(file(section("NEW01", "One", "Conditions", "Synth Mutual"), section("NEW02", "Two", "Conditions", "Any insurer")));
    const text = JSON.stringify(result.toCreate);
    expect(text).not.toContain(String(SOURCE_INSURER));
    expect(text).not.toContain(String(SCHEME_ID));
    expect(result.toCreate.map((item) => item.insurerId)).toEqual([INSURER_A, 0]);
  });
});
