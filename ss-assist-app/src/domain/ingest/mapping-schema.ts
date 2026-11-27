import { COMPOSITE_SUFFIXES } from "../question-set/control-types";
import { CLIENT_TYPES, COVER_FIELDS } from "./facts";

// The JSON schema of one mapping (facts.ts): the facts and their dispositions. It is the one source of the schema for
// the prompt and for the response_format output method of the map-submission task.
//
// - Each object allows no extra field, as parseMapping requires.
// - An optional field is not in required: the part of a cell or a client destination, the conversion of a mapped
//   value, and the destination of a clarification. parseMapping reads an optional field of null as absent.
// - A value with parts is a list of { part, value }. part is a suffix of the composite types (COMPOSITE_SUFFIXES).
//   Both fields are required. parseMapping refuses a repeated part. checkMapping checks the parts of each type.
// - The limits that the keywords cannot state stay in parseMapping and checkMapping: a fact id as an identifier, a
//   row from 0, an option of the question, and the form of a date or a number.
// - The schema has no field for an id of a scheme, a case, a client, or an agent (spec A12).
// The keywords are only those of the strict E1 run of 2026-11-26 (docs/model-results.md).

const text = { type: "string", minLength: 1 } as const;

function object(properties: Record<string, unknown>, description: string, required = Object.keys(properties)): Record<string, unknown> {
  return { type: "object", description, properties, required, additionalProperties: false };
}

function kind(value: string): Record<string, unknown> {
  return { type: "string", enum: [value] };
}

const SUFFIXES = [...new Set(Object.values(COMPOSITE_SUFFIXES).flatMap((suffixes) => [...(suffixes ?? [])]))];

const DESTINATION = {
  anyOf: [
    object({ kind: kind("question"), name: text }, "A question by its name in the context."),
    object({ kind: kind("part"), name: text, part: text }, "One part of a composite question, such as the Surname of a contact name."),
    object(
      { kind: kind("cell"), table: text, column: text, row: { type: "integer", description: "The row, from 0." }, part: text },
      "A column of a table or multi-page question in one row. The column is the name of the column without the table name before it.",
      ["kind", "table", "column", "row"],
    ),
    object({ kind: kind("client"), type: { type: "string", enum: [...CLIENT_TYPES] }, part: text }, "The client question of a Client type, with an optional part.", ["kind", "type"]),
    object({ kind: kind("cover"), field: { type: "string", enum: [...COVER_FIELDS] } }, "A cover date of the quote request."),
  ],
} as const;

// A composite value is a list of parts. Each part has its suffix and its value, and both are required. An object with
// one optional field for each suffix is not used: strict mode can fill each unused optional field with null, and
// parseMapping refuses a part that is not text.
const VALUE = {
  anyOf: [
    { type: "string" },
    {
      type: "array",
      description: "The parts of a composite question that the fact holds, each part once.",
      items: object({ part: { type: "string", enum: SUFFIXES }, value: { type: "string" } }, "One part of a composite question, by its suffix."),
    },
  ],
} as const;

const FACT = object(
  {
    id: { type: "string", minLength: 1, description: "A short id of the fact, such as fact-1. It is unique in the reply." },
    topic: text,
    label: text,
    value: { type: "string", description: "The fact as the submission gives it." },
    source: kind("submission"),
    quote: { type: "string", minLength: 1, description: "The exact text of the submission that gives the fact." },
  },
  "One fact of the submission.",
);

const DISPOSITION = {
  anyOf: [
    object(
      { factId: text, state: kind("mapped"), destination: DESTINATION, value: VALUE, conversion: text },
      "The fact answers a question. Give a conversion when the value differs from the fact.",
      ["factId", "state", "destination", "value"],
    ),
    object({ factId: text, state: kind("not mapped"), reason: text }, "The fact belongs to the quote, but no question of the context takes it."),
    object(
      { factId: text, state: kind("needs clarification"), question: text, destination: DESTINATION },
      "The person must answer before the fact can map. Give the destination of the question that the value belongs to when you know it.",
      ["factId", "state", "question"],
    ),
    object({ factId: text, state: kind("not relevant"), reason: text }, "The fact has no effect on the quote."),
    object({ factId: text, state: kind("replaced"), reason: text, replacedBy: text }, "A later fact replaces this fact. replacedBy is the id of the later fact."),
  ],
} as const;

export const MAPPING_SCHEMA = object(
  { facts: { type: "array", items: FACT }, dispositions: { type: "array", items: DISPOSITION } },
  "The facts of the submission, and one disposition for each fact.",
) as Record<string, unknown>;
