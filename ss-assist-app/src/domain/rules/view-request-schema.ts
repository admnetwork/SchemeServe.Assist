import { GROUP_BY_VALUES, SHOW_VALUES } from "./filter";
import { RULE_CHECK_IDS } from "./view-request";

// The JSON schema of one ViewRequest (view-request.ts). It is the one source of the schema for the prompt and for the
// tools and response_format output methods of the model adapter.
//
// The schema has the kinds and the fields of parseViewRequest:
// - Each variant allows no extra field.
// - The optional fields of filter, test, and open-warnings are not in required. This is different from ONE_CHANGE_SCHEMA, which
//   requires every field. A filter field set to null clears that control, so null cannot also mean "no change".
//   A strict output mode that needs every field required would refuse this schema. E5 measures it.
// - The limits that the schema keywords of E1 cannot state stay in parseViewRequest: at least one filter field, an id
//   from 0 or 1, and a reason of no more than NOT_UNDERSTOOD_REASON_MAX characters. The prompt states them.
// The root is an object with one variant for each kind. insurer-change has one variant for each mode.
// The keywords are only those of the strict E1 run of 2026-11-26 (docs/model-results.md).

const name = { type: "string", minLength: 1 } as const;
const integer = { type: "integer" } as const;
const boolean = { type: "boolean" } as const;
const orNull = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });

function object(properties: Record<string, unknown>, description: string, required = Object.keys(properties)): Record<string, unknown> {
  return { type: "object", description, properties, required, additionalProperties: false };
}

function kind(value: string): Record<string, unknown> {
  return { type: "string", enum: [value] };
}

export const VIEW_REQUEST_SCHEMA = {
  type: "object",
  anyOf: [
    object({ kind: kind("search"), text: name }, "Set the search box of the rules view."),
    object(
      {
        kind: kind("filter"),
        text: { anyOf: [{ type: "string" }, { type: "null" }] },
        insurer: orNull(integer),
        recordType: orNull(name),
        status: orNull(name),
        show: { type: "string", enum: [...SHOW_VALUES] },
        groupBy: { type: "string", enum: [...GROUP_BY_VALUES] },
      },
      "Set the search box and the controls together. Give only the fields that the request names. null clears that control.",
      ["kind"],
    ),
    object({ kind: kind("open-rule"), ruleId: integer }, "Open one rule by its rule id."),
    object({ kind: kind("compare-insurers"), left: integer, right: integer }, "Compare the rules of two insurers of the scheme."),
    object({ kind: kind("compare-schemes"), otherSchemeId: integer }, "Compare the rules of the open scheme with another scheme."),
    object(
      { kind: kind("insurer-change"), mode: { type: "string", enum: ["run-off"] }, from: integer },
      "List the rules that a run-off of one insurer touches.",
    ),
    object(
      { kind: kind("insurer-change"), mode: { type: "string", enum: ["add"] }, from: integer, to: integer },
      "List the rules of the insurer from that the new insurer to does not have.",
    ),
    object(
      { kind: kind("test"), caseId: integer, status: name, insurer: integer, includeOff: boolean, includeRuleId: integer },
      "Run the rules on one case by the case id that the SchemeServe case screen shows.",
      ["kind", "caseId"],
    ),
    object(
      { kind: kind("open-warnings"), checkId: { type: "string", enum: [...RULE_CHECK_IDS] } },
      "Open the Warnings tab. Give checkId only when the request asks about one check.",
      ["kind"],
    ),
    object({ kind: kind("not-understood"), reason: name }, "No view action fits the request. Say why in a short reason."),
  ],
} as const satisfies Record<string, unknown>;
