import { describe, expect, it } from "vitest";
import { acturisBundle } from "../../../test/acturis-bundle";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture } from "../../../test/acturis-units";
import { ON_LOOKUPS } from "../../../test/lookup-choices";
import { DEFAULT_BATCH_LIMITS } from "../bundle/batch";
import { checkBundle } from "../bundle/check";
import type { SourceIdSlot } from "../bundle/types";
import { buildFromUnits } from "./acturis-build";
import { coverageOf } from "./coverage";
import { unitId } from "./units";

// The long lists of the two approved workbooks as lookups in a bundle (slice 11 Task 12).

describe.each([
  {
    file: ACTURIS_FIXTURES.propertyOwners,
    // The name, the rows, and the number of source questions of each lookup.
    lookups: [
      ["Property Owners - Previous insurer", 418, 1],
      ["Property Owners - Previous commercial occupant type", 975, 1],
      ["Property Owners - Occupant Type", 975, 1],
    ],
    // The controls on a lookup: 1 question, 1 column, and 20 columns of the commercial occupants.
    controls: 22,
    answers: { built: 2368, merged: 0, "not-built": 0, failed: 0 },
  },
  {
    file: ACTURIS_FIXTURES.commercialCombined,
    lookups: [
      ["Commercial Combined Package - Previous insurer", 417, 1],
      ["Commercial Combined Package - Trade", 1782, 1],
      ["Commercial Combined Package - Make and model of safe", 3063, 4],
    ],
    controls: 6,
    // Each of the 4 safe lists repeats 13 answers.
    answers: { built: 417 + 1782 + 4 * 3063, merged: 4 * 13, "not-built": 0, failed: 0 },
  },
])("the lookups of $file", ({ file, lookups, controls, answers }) => {
  const { units } = loadActurisFixture(file);
  const build = buildFromUnits({ units, base: baseSet(), choices: ON_LOOKUPS });
  const rowsOf = (body: unknown) => (body as { rows: { rowNumber: number; items: string[] }[] }).rows;

  it("has one lookup for each different list, with one row for each different answer", () => {
    expect(build.lookups.map((lookup) => [lookup.name, rowsOf(lookup.record.body).length, lookup.unitIds.length])).toEqual(lookups);
  });

  it("gives each answer row a state, and links it to the row of the lookup with its answer", () => {
    const lists = units.filter((unit) => build.lookups.some((lookup) => lookup.unitIds.includes(unit.id)));
    const rows = lists.flatMap((unit) => unit.answerRows);
    expect(coverageOf(rows.map((row) => unitId("with-answers", row.row)), build.answers)).toMatchObject({ total: rows.length, errors: [], blocked: false, counts: answers });
    const held = new Map(build.lookups.map((lookup) => [lookup.sourceId, rowsOf(lookup.record.body)]));
    const linked = build.answers.map((answer) => held.get(answer.lookupId ?? 0)?.[(answer.lookupRow ?? 0) - 1]?.items[0]);
    expect(linked).toEqual(rows.map((row) => row.answer.trim()));
  });

  it("makes a bundle that passes the whole check, and each control names its lookup through its slot", async () => {
    const { files, records, manifest } = await acturisBundle(build);
    expect((await checkBundle(files)).problems).toEqual([]);
    const slots = records.filter(({ unit }) => unit.kind === "page").flatMap(({ sourceIds }) => sourceIds.filter((slot: SourceIdSlot) => slot.idKind === "lookup"));
    expect(slots).toHaveLength(controls);
    const ids = build.lookups.map((lookup) => lookup.sourceId);
    for (const slot of slots) {
      expect(slot.path).toMatch(/\.fileLookup$/);
      expect(ids).toContain(slot.sourceId);
    }
    expect(manifest.references.filter((reference) => reference.kind === "lookup").map(({ name, held }) => [name, held]).sort()).toEqual(lookups.map(([name]) => [name, true]).sort());
  });

  it("splits a lookup into parts by the row limit of the export", async () => {
    const { files, records } = await acturisBundle(build, { ...DEFAULT_BATCH_LIMITS, maxLookupRows: 400 });
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(records.filter(({ unit }) => unit.kind === "lookup")).toHaveLength(lookups.reduce((sum, [, rows]) => sum + Math.ceil(Number(rows) / 400), 0));
  });
});
