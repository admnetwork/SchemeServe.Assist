import { describe, expect, it } from "vitest";
import type { MappingState, ReviewedMapping } from "../../domain/bundle/mapping";
import type { IdKind, UnitKind } from "../../domain/bundle/types";
import { nextStop, reviewGroups, sameMapping, stopsOf } from "./review-groups";
import { mappingNote, openKindsText, usesText } from "./words";

// The groups, the lines, and the short words of the mapping review (slice 19 Task 8). Synthetic data only.

let next = 1;
function mapping(idKind: IdKind, byName: MappingState, over: Partial<ReviewedMapping> = {}): ReviewedMapping {
  const id = next++;
  return { key: `${idKind}-${id}`, idKind, sourceId: id, name: `Synth ${id}`, state: byName, byName, candidates: [], held: true, problems: [], uses: [], ...over };
}
const many = (count: number, idKind: IdKind, byName: MappingState) => Array.from({ length: count }, () => mapping(idKind, byName));
const review = (mappings: ReviewedMapping[]) => {
  const counts = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const { state } of mappings) counts[state] += 1;
  return { mappings, counts };
};
const uses = (counts: Partial<Record<UnitKind, number>>) =>
  Object.entries(counts).flatMap(([kind, count]) => Array.from({ length: count }, (_, index) => ({ unit: { kind: kind as UnitKind, sourceId: index + 1 }, label: `${kind} ${index + 1}` })));

describe("The groups of the mapping review", () => {
  it("give one line for the types, the risk groups, and the endorsements that need nothing", () => {
    const groups = reviewGroups(review([...many(9, "condition-type", "matched"), ...many(12, "action-type", "matched"), ...many(4, "risk-group", "create"), ...many(265, "endorsement", "create")]));
    const lines = groups.flatMap(({ lines }) => lines);
    expect(lines.map((line) => (line.kind === "fold" ? line.rows.length : 1))).toEqual([265, 9, 12, 4]);
  });

  it("keep an open item out of the line of its group", () => {
    const open = mapping("action-type", "unresolved");
    const lines = reviewGroups(review([...many(11, "action-type", "matched"), open])).flatMap(({ lines }) => lines);
    expect(lines).toHaveLength(2);
    expect(lines.find((line) => line.kind === "row")).toMatchObject({ mapping: { key: open.key } });
  });

  it("give each insurer and lookup its own line up to 5, and one line for more", () => {
    expect(reviewGroups(review(many(5, "lookup", "matched")))[0].lines).toHaveLength(5);
    expect(reviewGroups(review(many(6, "lookup", "matched")))[0].lines).toHaveLength(1);
  });

  it("give an endorsement that the target scheme has already a line apart from the new ones", () => {
    const matched = { ...mapping("endorsement", "create"), state: "matched" as const };
    const lines = reviewGroups(review([...many(3, "endorsement", "create"), matched]))[0].lines;
    expect(lines.map((line) => (line.kind === "fold" ? line.rows.length : line.mapping.state))).toEqual([3, "matched"]);
  });

  it("keep an item in its line after a choice, and count it when it opens", () => {
    const rows = many(6, "insurer", "matched");
    rows[2] = { ...rows[2], state: "unresolved", choice: { kind: "create" } };
    const [line] = reviewGroups(review(rows))[0].lines;
    expect(line).toMatchObject({ kind: "fold", open: 1 });
  });

  it("show an item with a kept choice of an earlier session in its own line", () => {
    const rows = many(7, "insurer", "matched");
    expect(reviewGroups(review(rows), new Set([rows[2].key]))[0].lines).toHaveLength(2);
  });
});

describe("The way to the next item of a count", () => {
  const types = many(3, "condition-type", "matched");
  const [first, second] = many(2, "insurer", "choice");
  const groups = reviewGroups(review([first, second, ...types]));

  it("goes to each item in the order of the page, and starts again", () => {
    const one = nextStop(groups, "choice", undefined);
    expect(one?.key).toBe(first.key);
    const two = nextStop(groups, "choice", one?.key);
    expect(two?.key).toBe(second.key);
    expect(nextStop(groups, "choice", two?.key)?.key).toBe(first.key);
  });

  it("goes on from an item that the person resolved", () => {
    const resolved = reviewGroups(review([{ ...first, state: "matched" }, second, ...types]));
    expect(nextStop(resolved, "choice", first.key)?.key).toBe(second.key);
  });

  it("names the line that must open for an item", () => {
    expect(stopsOf(groups, "matched").map(({ key }) => key)).toEqual(types.map(({ key }) => key));
    expect(stopsOf(groups, "matched")[0].fold).toBeTruthy();
    expect(nextStop(groups, "broken", undefined)).toBeUndefined();
  });
});

describe("The short words of an item", () => {
  it("count what an item blocks, by kind", () => {
    expect(usesText(mapping("insurer", "unresolved", { uses: uses({ endorsement: 2, rule: 96 }) }))).toBe("Blocks 2 endorsements and 96 rules.");
    expect(usesText(mapping("insurer", "matched", { uses: uses({ rule: 1 }) }))).toBe("Used by 1 rule.");
    expect(usesText(mapping("insurer", "matched"))).toBeUndefined();
  });

  it("say that a lookup is reused and that its rows are not compared", () => {
    const lookup = mapping("lookup", "matched");
    expect(mappingNote(lookup, "labs")?.text).toBe("reused, rows not compared");
    expect(mappingNote(lookup, "labs", new Set([lookup.key]))).toBeUndefined();
  });

  it("tell an item that is gone from an item that the account may not read", () => {
    const note = (idKind: IdKind, broken: ReviewedMapping["broken"]) => mappingNote(mapping(idKind, "broken", { broken }), "labs")?.text;
    expect(note("lookup", "gone")).toBe("not found on the source");
    expect(note("lookup", "refused")).toBe("the export account may not read it");
    expect(note("endorsement", "other-insurer")).toBe("only under another insurer on the source");
  });

  it("name the open items by kind beside the button", () => {
    expect(openKindsText(review([mapping("insurer", "unresolved"), mapping("action-type", "unresolved"), ...many(2, "lookup", "choice")]))).toBe("1 insurer and 1 action type not resolved, and 2 choices open.");
    expect(openKindsText(review([mapping("lookup", "choice")]))).toBe("1 choice open.");
    expect(openKindsText(review([mapping("lookup", "matched")]))).toBeUndefined();
  });
});

describe("sameMapping", () => {
  it("is true for the same content in a new object, and false after a change", () => {
    const one = mapping("insurer", "matched", { target: { id: 7, name: "Synth" } });
    expect(sameMapping(one, { ...one, target: { id: 7, name: "Synth" }, problems: [] })).toBe(true);
    expect(sameMapping(one, { ...one, target: { id: 8, name: "Synth" } })).toBe(false);
    expect(sameMapping(one, { ...one, chosen: true })).toBe(false);
  });
});
