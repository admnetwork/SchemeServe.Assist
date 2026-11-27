import { describe, expect, it } from "vitest";
import { propertyOwnersSet, RESIDENTIAL_LOOKUP } from "../../../test/property-owners-set";
import { mappingContext } from "../../domain/ingest/mapping-context";
import { MAPPING_SCHEMA } from "../../domain/ingest/mapping-schema";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { estimateTokens, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionFixedPart, mapSubmissionMessages } from "./map-submission";

// All names and values are synthetic.

const context = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), new Map([[RESIDENTIAL_LOOKUP, ["Residential - House"]]]));
const SUBMISSION = "Synthetic submission. Start date: 1 June 2026.";

describe("the map-submission prompt", () => {
  it("has an output name that the response_format method accepts", () => {
    expect(MAP_SUBMISSION_OUTPUT_NAME).toMatch(/^[a-z_]+$/);
  });

  it("sends the fixed part first as the system message, then the context, then the whole submission", () => {
    const messages = mapSubmissionMessages(context, SUBMISSION);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: mapSubmissionFixedPart() });
    expect(messages[1]!.role).toBe("user");
    const user = messages[1]!.content;
    const at = user.indexOf(JSON.stringify(context));
    expect(at).toBeGreaterThan(-1);
    expect(user.indexOf(SUBMISSION)).toBeGreaterThan(at);
    expect(user.endsWith(SUBMISSION)).toBe(true);
  });

  it("puts the schema in the fixed part, and no context or submission", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).toContain(JSON.stringify(MAPPING_SCHEMA));
    expect(fixed).not.toContain(SUBMISSION);
    expect(fixed).not.toContain("Residential - House");
  });

  it("states the rules that code checks: exact quotes, one disposition, options, forms, conversions, misfits, and gates", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of ["quote", "exactly one disposition", "yyyy-MM-dd", "conversion", "needs clarification", "gate", "Never invent an id"]) {
      expect(fixed).toContain(words);
    }
  });

  // sliceForModel reserves UNIT_RESERVED_TOKENS for the text of a unit that is not the context or the submission. The
  // fixed part and the labels of the user message must fit in it, so that a unit that sliceForModel gives always
  // passes the window check of the act route.
  it("fits the fixed part and the labels in the reserve of a unit", () => {
    const [system, user] = mapSubmissionMessages(context, SUBMISSION);
    const labels = user!.content.replace(JSON.stringify(context), "").replace(SUBMISSION, "");
    expect(estimateTokens(system!.content) + estimateTokens(labels)).toBeLessThanOrEqual(UNIT_RESERVED_TOKENS);
  });
});
