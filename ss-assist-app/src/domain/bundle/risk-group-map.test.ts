import { describe, expect, it } from "vitest";
import { keyOf, MANIFEST, MAPPINGS, OFFSET, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { reviewMappings, type MappingChoice, type MappingTarget } from "./mapping";
import { addEntry, emptyImportMap } from "./import-map";
import { mappedRiskGroups, RISK_GROUP_TEXT, riskGroupItems } from "./risk-group-map";

// Slice 10 Task 6: in existing mode, a risk group of the bundle maps by exact name to a risk group of the target scheme,
// from GET /riskgroups/scheme/{id} in this session. Every value is synthetic. Every target id differs from its source id
// by OFFSET, so that a leaked source id fails a test.

const GROUP = keyOf("risk-group", 11);

function riskGroup(target: MappingTarget, choices: [string, MappingChoice][] = []) {
  const found = reviewMappings(MAPPINGS, new Map(choices), target).mappings.find(({ key }) => key === GROUP);
  if (!found) throw new Error("no risk-group mapping");
  return found;
}

const withGroups = (groups: { id: number; name: string }[]): MappingTarget => ({ ...TARGET, riskGroups: groups });

describe("risk-group mapping to the target scheme", () => {
  it("gives the target risk groups of the scheme read as target items", () => {
    expect(riskGroupItems(TARGET_SCHEME)).toEqual([{ id: 11 + OFFSET, name: "Buildings" }]);
  });

  it("keeps the slice 7 create for a new scheme, where the review has no target risk groups", () => {
    expect(riskGroup(TARGET).state).toBe("create");
  });

  it("matches an exact name to the target id", () => {
    const mapping = riskGroup(withGroups([{ id: 77 + OFFSET, name: "Contents" }, { id: 11 + OFFSET, name: "Buildings" }]));
    expect(mapping).toMatchObject({ state: "matched", target: { id: 11 + OFFSET, name: "Buildings" }, reason: RISK_GROUP_TEXT.matched });
  });

  it("does not match a case or space variant, and offers each target risk group as a choice", () => {
    const groups = [{ id: 11 + OFFSET, name: "buildings " }, { id: 77 + OFFSET, name: "Contents" }];
    const mapping = riskGroup(withGroups(groups));
    expect(mapping.state).toBe("choice");
    expect(mapping.target).toBeUndefined();
    expect(mapping.candidates).toEqual(groups);
    expect(mapping.reason).toBe(RISK_GROUP_TEXT.noMatch);
  });

  it("needs a choice between two risk groups of the same exact name", () => {
    const groups = [{ id: 11 + OFFSET, name: "Buildings" }, { id: 12 + OFFSET, name: "Buildings" }, { id: 77 + OFFSET, name: "Contents" }];
    const mapping = riskGroup(withGroups(groups));
    expect(mapping).toMatchObject({ state: "choice", candidates: groups.slice(0, 2), reason: RISK_GROUP_TEXT.several(2) });
  });

  it("is not resolved when the target scheme has no risk group", () => {
    expect(riskGroup(withGroups([]))).toMatchObject({ state: "unresolved", candidates: [], reason: RISK_GROUP_TEXT.none });
  });

  it("takes the person's pick of a target risk group", () => {
    const target = withGroups([{ id: 77 + OFFSET, name: "Contents" }]);
    const mapping = riskGroup(target, [[GROUP, { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } }]]);
    expect(mapping).toMatchObject({ state: "matched", target: { id: 77 + OFFSET, name: "Contents" }, chosen: true });
  });

  it("refuses a pick that is not a risk group of the target scheme, such as the source id", () => {
    const target = withGroups([{ id: 77 + OFFSET, name: "Contents" }]);
    for (const id of [11, 78 + OFFSET]) {
      const mapping = riskGroup(target, [[GROUP, { kind: "use", target: { id, name: "Buildings" } }]]);
      expect(mapping.state).toBe("choice");
      expect(mapping.target).toBeUndefined();
    }
  });

  // Review point 1: an earlier run recorded the risk group in the import map. The map wins over a name match, as in the
  // plan, so that a later batch does not stop with another target id and no way out.
  it("uses the import map entry of an earlier run over an exact name match, and refuses a pick", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: GROUP, idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: 77 + OFFSET, how: "matched" });
    const mapped = mappedRiskGroups(map, MANIFEST.bundleId, "dev");
    expect(mapped.get(GROUP)).toEqual({ id: 77 + OFFSET, name: "Buildings" });
    const target = { ...withGroups([{ id: 11 + OFFSET, name: "Buildings" }, { id: 77 + OFFSET, name: "Contents" }]), mappedRiskGroups: mapped };
    expect(riskGroup(target)).toMatchObject({ state: "matched", target: { id: 77 + OFFSET }, reason: RISK_GROUP_TEXT.inMap });
    const picked = riskGroup(target, [[GROUP, { kind: "use", target: { id: 11 + OFFSET, name: "Buildings" } }]]);
    expect(picked).toMatchObject({ state: "matched", target: { id: 77 + OFFSET } });
    expect(picked.chosen).toBeUndefined();
  });

  it("reads no risk group from the import map of another bundle or environment", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: GROUP, idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: 77 + OFFSET, how: "matched" });
    expect(mappedRiskGroups(map, "other-bundle", "dev").size).toBe(0);
    expect(mappedRiskGroups(map, MANIFEST.bundleId, "labs").size).toBe(0);
    expect(mappedRiskGroups(undefined, MANIFEST.bundleId, "dev").size).toBe(0);
  });

  it("refuses a pick of a risk group for a new scheme", () => {
    const mapping = riskGroup(TARGET, [[GROUP, { kind: "use", target: { id: 11 + OFFSET, name: "Buildings" } }]]);
    expect(mapping.state).toBe("create");
  });
});
