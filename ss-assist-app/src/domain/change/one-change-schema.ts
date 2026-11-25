import { CONTROL_TYPES } from "../question-set/control-types";

// The JSON schema of one change (one-change.ts). It is the one source of the schema for the prompt and for the
// tools and response_format output methods of the model adapter.
//
// The schema is a little stricter than parseOneChange, so that a strict output mode can use it:
// - Each object allows no extra field and requires every field.
// - A new question always has options. A question with no options has an empty list, which parseOneChange accepts.
// - Each string that parseOneChange needs to be not empty has minLength 1. An option key also has it.
// The root is an object with one variant for each op. update-question has one variant for each type of value.

const text = { type: "string" } as const;
const name = { type: "string", minLength: 1 } as const;
const controlType = { type: "string", enum: [...CONTROL_TYPES] } as const;

function object(properties: Record<string, unknown>, description?: string): Record<string, unknown> {
  return {
    type: "object",
    ...(description === undefined ? {} : { description }),
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const option = object({ key: name, value: text });

const question = object({
  formName: name,
  controlType,
  text,
  required: { type: "boolean" },
  options: { type: "array", items: option },
});

export const ONE_CHANGE_SCHEMA = {
  type: "object",
  anyOf: [
    object(
      { op: { type: "string", enum: ["add-question"] }, page: name, after: { anyOf: [name, { type: "null" }] }, question },
      "Add a new question to a page. after is the form name of the question before it, or null for the start of the page.",
    ),
    object(
      { op: { type: "string", enum: ["update-question"] }, formName: name, field: { type: "string", enum: ["text", "helpText"] }, value: text },
      "Change the text or the help text of one question.",
    ),
    object(
      { op: { type: "string", enum: ["update-question"] }, formName: name, field: { type: "string", enum: ["required"] }, value: { type: "boolean" } },
      "Make one question required or optional.",
    ),
    object(
      { op: { type: "string", enum: ["update-question"] }, formName: name, field: { type: "string", enum: ["controlType"] }, value: controlType },
      "Change the control type of one question.",
    ),
    object({ op: { type: "string", enum: ["add-option"] }, formName: name, option }, "Add one option to a select question."),
    object(
      { op: { type: "string", enum: ["duplicate"] }, formName: name, reason: text },
      "The request asks for a question that exists. Name it and make no change.",
    ),
  ],
} as const satisfies Record<string, unknown>;
