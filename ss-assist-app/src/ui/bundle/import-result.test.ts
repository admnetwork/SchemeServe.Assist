import { describe, expect, it } from "vitest";
import { BLOCKED_UNITS, keyOf, plan, RESOLVING } from "../../../test/import-plan";
import { addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import { importResultMarkdown } from "./import-result";

// Slice 7 Task 10, review R2: the result of a run as a markdown download. It holds step titles, states, fixed
// messages, ids, and names. Synthetic data only.

describe("importResultMarkdown", () => {
  it("lists each step with its state and message, the read-back count, and the import map", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const map = addEntry(emptyImportMap("b-plan-1", "dev"), { key: keyOf("lookup", 14), idKind: "lookup", sourceId: 14, name: "Synth Flood", targetId: 2014, how: "created" });
    const text = importResultMarkdown(built, {
      result: {
        steps: [
          { n: 1, state: "done", message: "Created: Calder Re (id 2009)." },
          { n: 3, state: "done", message: "Created empty, with its columns and no rows: Synth Flood (id 2014), used by Rule 44." },
          { n: 6, state: "outcome unknown", message: "SchemeServe returned status 500." },
        ],
        readBack: [{ field: "Insurer Calder Re: name", intended: "Calder Re", readBack: "Calder Re", matches: true }],
        sideEffects: [],
      },
      loadAgain: false,
    }, map);
    expect(text).toMatch(/^# Import result: Synth Home to dev\n/);
    expect(text).toContain("| 1 | Create 1 insurer | Done | Created: Calder Re (id 2009). |");
    expect(text).toContain("Created empty, with its columns and no rows: Synth Flood (id 2014), used by Rule 44.");
    expect(text).toContain("| 6 | Create 2 endorsements from endorsements-1.json | Outcome unknown |");
    expect(text).toContain("1 value read back, 0 differ");
    expect(text).toContain("| lookup | 14 | Synth Flood | 2014 | created |");
  });

  it("names a differing field and holds none of its text (re-review 1)", () => {
    const built = plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS });
    const text = importResultMarkdown(built, {
      result: {
        steps: [{ n: 6, state: "failed", message: "The read-back differs from the bundle." }],
        readBack: [{ field: "Endorsement END1: body", intended: "Synthetic clause alpha", readBack: "Synthetic clause beta", matches: false }],
        sideEffects: [],
      },
      loadAgain: false,
    }, undefined);
    expect(text).toContain("Endorsement END1: body: differs");
    expect(text).not.toContain("Synthetic clause");
  });
});
