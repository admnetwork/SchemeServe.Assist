import { describe, expect, it } from "vitest";
import { propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { mappingContext } from "../../domain/ingest/mapping-context";
import { UNIT_SCHEMA } from "../../domain/ingest/mapping-schema";
import type { Fact } from "../../domain/ingest/facts";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { estimateTokens, UNIT_RESERVED_TOKENS } from "../../domain/ingest/units";
import { MAP_SUBMISSION_OUTPUT_NAME, mapSubmissionFixedPart, mapSubmissionMessages } from "./map-submission";

// All names and values are synthetic.

const context = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), new Map([[RESIDENTIAL_LOOKUP, ["Residential - House"]]]));
const SUBMISSION = "Synthetic submission. Start date: 1 June 2026.";
const FACTS: Fact[] = [{ id: "fact-1", topic: "submission", label: "Start date", value: "1 June 2026", source: "submission", quote: "Start date: 1 June 2026" }];
// The facts as the unit prompt gives them: the id, the label, the value, and the quote.
const FACT_LIST = JSON.stringify([{ id: "fact-1", label: "Start date", value: "1 June 2026", quote: "Start date: 1 June 2026" }]);

describe("the map-submission prompt", () => {
  it("has an output name that the response_format method accepts", () => {
    expect(MAP_SUBMISSION_OUTPUT_NAME).toMatch(/^[a-z_]+$/);
  });

  // Review O5 (model-analysis rule 4): the facts and the submission are the same for each unit of a job, so they come
  // before the context of the unit.
  it("sends the fixed part first as the system message, then the facts with their ids, the whole submission, and the context", () => {
    const messages = mapSubmissionMessages(context, FACTS, SUBMISSION);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: mapSubmissionFixedPart() });
    expect(messages[1]!.role).toBe("user");
    const user = messages[1]!.content;
    const facts = user.indexOf(FACT_LIST);
    expect(facts).toBeGreaterThan(-1);
    const submission = user.indexOf(SUBMISSION);
    expect(submission).toBeGreaterThan(facts);
    expect(user.indexOf(JSON.stringify(context))).toBeGreaterThan(submission);
    expect(user.endsWith(JSON.stringify(context))).toBe(true);
    // Two units of one job share the text up to the context.
    const other = mapSubmissionMessages({ ...context, pages: context.pages.slice(1) }, FACTS, SUBMISSION)[1]!.content;
    expect(other.slice(0, user.indexOf(JSON.stringify(context)))).toBe(user.slice(0, user.indexOf(JSON.stringify(context))));
  });

  it("puts the schema in the fixed part, and no context or submission", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).toContain(JSON.stringify(UNIT_SCHEMA));
    expect(fixed).not.toContain(SUBMISSION);
    expect(fixed).not.toContain("Residential - House");
  });

  it("states the rules that code checks: the given fact ids, the facts of the pages only, options, forms, conversions, misfits, and gates", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of ["fact ids of the list", "only for the facts that a question of the context takes", "yyyy-MM-dd", "conversion", "needs clarification", "gate", "Never invent an id"]) {
      expect(fixed).toContain(words);
    }
  });

  // Nic's decision of 2026-11-27, after the real E3 run: the model gave a question destination for 205 columns of the
  // multi-row question MP, and code dropped each one.
  it("says that a question with a parent is a column of a multi-row question, and takes only a cell destination with a row for each item", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of ["A question with a parent is a column of a multi-row question", "only a cell destination", "never a question destination", "the table is the parent", "row counts from 0", "one row for each property or item"]) {
      expect(fixed).toContain(words);
    }
  });

  // Nic's decision of 2026-11-27: gates stay gates. The real E3 run answered Yes to two gates from a request for the cover.
  it("says that a request for a cover is not a Yes to its gate question, and that a gate with no explicit Yes or No needs clarification", () => {
    const fixed = mapSubmissionFixedPart();
    for (const words of [
      "An explicit request for a cover is not a Yes to its gate question",
      "a list of covers to quote",
      "a row of a cover table",
      'no explicit Yes or No to a gate question, give "needs clarification" with the gate question as the destination',
    ]) {
      expect(fixed).toContain(words);
    }
  });

  // Nic, 2026-11-27: a list of more than 255 options goes to the model with no options. The model gives the value as
  // the submission writes it, and code matches it against the full list.
  it("tells the model to give the value of a long list as the submission writes it, and sends no option of the list", () => {
    const fixed = mapSubmissionFixedPart();
    expect(fixed).toContain("long list");
    expect(fixed).toContain("as the submission writes it");
    const long = Array.from({ length: 256 }, (_value, index) => `Synthetic trade ${index + 1}`);
    const withLong = mappingContext(setBehaviour(propertyOwnersSet(), "FirstPremium"), new Map([[TRADE_LOOKUP, long]]));
    const [, user] = mapSubmissionMessages(withLong, FACTS, SUBMISSION);
    expect(user!.content).toContain('"kind":"long-list"');
    expect(user!.content).not.toContain("Synthetic trade 1");
  });

  // sliceForModel reserves UNIT_RESERVED_TOKENS for the text of a unit that is not the context or the submission. The
  // fixed part and the labels of the user message must fit in it, so that a unit that sliceForModel gives always
  // passes the window check of the act route.
  it("fits the fixed part and the labels in the reserve of a unit", () => {
    const [system, user] = mapSubmissionMessages(context, FACTS, SUBMISSION);
    const labels = user!.content.replace(JSON.stringify(context), "").replace(FACT_LIST, "").replace(SUBMISSION, "");
    expect(estimateTokens(system!.content) + estimateTokens(labels)).toBeLessThanOrEqual(UNIT_RESERVED_TOKENS);
  });
});
