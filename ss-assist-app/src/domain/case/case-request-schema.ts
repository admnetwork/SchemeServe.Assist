import { CASE_REQUEST_TEXT_MAX, LIST_STATUSES } from "./case-request";
import { CASE_DATE_TYPES, CASE_TYPES, TARGET_STATUSES } from "./statuses";

// The JSON schema of one CaseRequest (case-request.ts). It is the one source of the schema for the prompt and for the
// tools and response_format output methods of the model adapter.
//
// The schema has the kinds and the fields of parseCaseRequest:
// - Each variant allows no extra field.
// - The optional fields of list-scheme-cases and the caseId of propose-status are not in required. A strict output
//   mode that needs every field required would refuse this schema. E6 measures it.
// - The limits that the schema keywords of E1 cannot state stay in parseCaseRequest: a date as YYYY-MM-DD that
//   exists, a list with no repeated item, a case id from 1, and a text of no more than CASE_REQUEST_TEXT_MAX
//   characters. The descriptions state them for the prompt.
// The root is an object with one variant for each kind.
// The keywords are only those of the strict E1 run of 2026-11-26 (docs/model-results.md).

const name = { type: "string", minLength: 1 } as const;
const integer = { type: "integer" } as const;
const date = { type: "string", minLength: 1 } as const;
const status = { type: "string", enum: [...TARGET_STATUSES] } as const;

function object(properties: Record<string, unknown>, description: string, required = Object.keys(properties)): Record<string, unknown> {
  return { type: "object", description, properties, required, additionalProperties: false };
}

function kind(value: string): Record<string, unknown> {
  return { type: "string", enum: [value] };
}

export const CASE_REQUEST_SCHEMA = {
  type: "object",
  anyOf: [
    object(
      {
        kind: kind("list-scheme-cases"),
        statuses: { type: "array", items: { type: "string", enum: [...LIST_STATUSES] } },
        types: { type: "array", items: { type: "string", enum: [...CASE_TYPES] } },
        dateType: { type: "string", enum: [...CASE_DATE_TYPES] },
        from: date,
        to: date,
      },
      "List the case records of the open scheme. Give only the filters that the request names. " +
        "A list of statuses or types has at least one item and no repeated item. " +
        "from and to are dates as YYYY-MM-DD, and from is not after to. " +
        "With from or to and no dateType, Core filters by CreatedDate. Give dateType when the request means another date.",
      ["kind"],
    ),
    object(
      { kind: kind("search-clients"), text: name },
      `Search the clients by name. text has no more than ${CASE_REQUEST_TEXT_MAX} characters.`,
    ),
    object({ kind: kind("open-case"), caseId: integer }, "Open one case by the case id that the SchemeServe case screen shows. A case id is an integer from 1."),
    object(
      { kind: kind("propose-status"), caseId: integer, status },
      "Propose a new status for one case. Give caseId only when the request names a case. A case id is an integer from 1. " +
        "With no caseId, the proposal is for the open case.",
      ["kind", "status"],
    ),
    object(
      { kind: kind("none"), reason: name },
      `No case action fits the request. Say why in a short reason of no more than ${CASE_REQUEST_TEXT_MAX} characters.`,
    ),
  ],
} as const satisfies Record<string, unknown>;
