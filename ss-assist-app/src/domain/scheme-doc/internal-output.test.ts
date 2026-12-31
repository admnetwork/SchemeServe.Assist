import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { http, noteFor, notesLookup, readsWith } from "../../../test/scheme-facts";
import { stripTags, threeReads } from "../../../test/three-insurers";
import { specification, specificationDocx, specificationFileName, specificationMarkdown } from "./document";
import { schemeFacts } from "./facts";
import { buildSummary, summaryInput, summaryUnits } from "./summary";
import { withSummary } from "./summary-section";
import type { FactReads } from "./types";

// The files of the internal reader must stay as they were before the insurer version (slice 13 Task 34). The hashes come from the code of
// main at 84f4152d. The usual scheme has the code of slice 19 Task 18: a limit in a rule sentence has separators, such as 250,000. The two with
// three insurers also have it: a document with no SendEmail value also sends an email. If a change of the internal document is on purpose, read the new files, then change the hash.
// The texts of SchemeServe in the fixtures are made up.

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

function filesOf(reads: FactReads, hasSummary: boolean): Record<string, string> {
  const facts = schemeFacts(reads, stripTags);
  const plain = specification(facts, new Date("2026-12-27T08:05:30Z"));
  const input = summaryInput(facts.facts);
  const units = summaryUnits(input.items);
  const own = units[0]!.items.find(({ kind }) => kind === "scheme")!.id;
  const answer = { sentences: [{ part: "covers" as const, text: "The product covers Retail synthetic shops.", ids: [own] }, { part: "covers" as const, text: "No item.", ids: [] }], groups: [] };
  const document = hasSummary ? withSummary(plain, buildSummary(input, units.map((unit) => ({ unit, answer })))) : plain;
  const parts = unzipSync(specificationDocx(document));
  return { name: specificationFileName(document, "md"), markdown: hash(specificationMarkdown(document)), docx: hash(Object.keys(parts).sort().map((part) => `${part}\n${strFromU8(parts[part]!)}`).join("\n")) };
}

it.each([
  ["a scheme with three insurers", threeReads(), false, "415ba0b6a098a526", "a4e54be0c9ecb950"],
  ["a scheme with three insurers and a summary", threeReads(), true, "46572234d46f0011", "ece2ca571a4ea075"],
  ["the usual scheme with a note", readsWith({ notes: notesLookup(noteFor("rule", "5001")) }), false, "c8a3fe467b3bd32b", "b6a66da987c2afd9"],
  ["a scheme with gaps", readsWith({ rules: http(403), insurers: http(500) }), true, "cb6ead94dd4b4af5", "3997d366bb33d726"],
])("does not change for %s", (_name, reads, hasSummary, markdown, docx) => {
  expect(filesOf(reads, hasSummary)).toEqual({ name: "product-specification-internal-dev-40001-saved-2026-12-24.md", markdown, docx });
});
