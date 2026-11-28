import { COMPOSITE_SUFFIXES } from "../question-set/control-types";
import { DERIVATIONS } from "./derived";
import { CLIENT_TYPES, COVER_FIELDS } from "./facts";

// The JSON schemas of the two model tasks of a submission mapping (extraction.ts): the facts of the extract-facts task,
// and the dispositions of one unit of the map-submission task. Each is the one source of its schema for the prompt and
// for the response_format output method. The response_format of a unit call adds the fact ids of the unit (unitSchema).
//
// - Each object allows no extra field, as parseExtraction and parseUnitReply require.
// - An optional field is not in required: the part of a cell or a client destination, the conversion of a mapped
//   value, the destination and the calculation of a clarification, and the label and the next quote pieces of a fact.
//   The parsers read an optional field of null as absent.
// - A value with parts is a list of { part, value }. part is a suffix of the composite types (COMPOSITE_SUFFIXES).
//   Both fields are required. parseMapping refuses a repeated part. checkMapping checks the parts of each type.
// - The limits that the keywords cannot state stay in parseMapping and checkMapping: a fact id as an identifier, a
//   row from 0, a fact id that code gave, an option of the question, and the form of a date or a number.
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
    object(
      { kind: kind("question"), name: text },
      "A question by its name in the context, only for a question with no parent. A question with a parent is a column of a multi-row question and takes a cell destination, never a question destination.",
    ),
    object({ kind: kind("part"), name: text, part: text }, "One part of a composite question, such as the Surname of a contact name."),
    object(
      { kind: kind("cell"), table: text, column: text, row: { type: "integer", description: "The row, from 0." }, part: text },
      "A column of a table or multi-page question in one row. The table is the parent of the column in the context. The column is the name of the column without the table name before it.",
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

// The dispositions of a unit. factId is the schema of a fact id: free text in the prompt, and an enum of the fact ids
// of the unit in the response_format of each call (unitSchema).
function disposition(factId: Record<string, unknown>): Record<string, unknown> {
  return {
    anyOf: [
      object(
        { factId, state: kind("mapped"), destination: DESTINATION, value: VALUE, conversion: text },
        "The fact answers a question. Give a conversion when the value differs from the fact.",
        ["factId", "state", "destination", "value"],
      ),
      object(
        {
          factId,
          state: kind("needs clarification"),
          question: text,
          destination: DESTINATION,
          conversion: { type: "string", enum: [...DERIVATIONS], description: "The calculation that code makes from the fact value, when the fact answers the question only after a calculation." },
        },
        "The person must answer before the fact can map. Give the destination of the question that the value belongs to when you know it.",
        ["factId", "state", "question"],
      ),
      object({ factId, state: kind("not relevant"), reason: text }, "The fact has no effect on the quote."),
      object({ factId, state: kind("replaced"), reason: text, replacedBy: factId }, "A later fact replaces this fact. replacedBy is the id of the later fact."),
    ],
  };
}

function unitReplySchema(factId: Record<string, unknown>): Record<string, unknown> {
  return object({ dispositions: { type: "array", items: disposition(factId) } }, "The dispositions of the given facts that the questions of the context take.");
}

// The reply of one unit of the map-submission task: the dispositions of the facts that the pages of the unit take, by
// the fact ids that code gave. A unit gives no fact and no "not mapped": code gives "not mapped" to a fact that no unit
// takes (Nic, 2026-11-27). The fixed part of the prompt shows this form, with a fact id as free text, so that the
// prompt stays the same for each unit.
export const UNIT_SCHEMA = unitReplySchema(text);

// The response_format schema of one unit call: UNIT_SCHEMA with factId and replacedBy as an enum of the fact ids that
// code gave to the unit (Task 9h, Nic, 2026-11-27). In E3 run 5, GLM 5.3 wrote "1" for "fact-1". With strict on, the
// model cannot write an id that is not in the enum. An empty enum is not a schema that the model can satisfy, so a
// unit with no fact gets no call, and this function refuses it.
export function unitSchema(factIds: readonly string[]): Record<string, unknown> {
  if (factIds.length === 0) throw new Error("A unit schema needs at least one fact id.");
  return unitReplySchema({ type: "string", enum: [...factIds] });
}

// The reply of the extract-facts task: the facts of the submission, with no id and no question (Nic, 2026-11-27).
// label is optional. quoteMore is optional: the next pieces of a quote, when a label stands between the lines of the
// value (Task 9j).
export const EXTRACTION_SCHEMA = object(
  {
    facts: {
      type: "array",
      items: object(
        {
          quote: { type: "string", minLength: 1, description: "The exact text of the submission that gives the fact." },
          quoteMore: {
            type: "array",
            items: text,
            description: "Only when the label of the value stands between the lines of the value: the next pieces of the quote, each the exact text of the submission, in the order of the submission.",
          },
          value: { type: "string", description: "The fact as the submission gives it." },
          label: { type: "string", minLength: 1, description: "A short name of the fact, such as Start date." },
        },
        "One fact of the submission.",
        ["quote", "value"],
      ),
    },
  },
  "The facts of the submission that can affect the quote.",
) as Record<string, unknown>;
