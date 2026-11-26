// The curated context of a request in words on the rules view. The browser builds it from the data that it read.
// The act route reads it with readRulesRequestContext and sends it to the model with the request text.
// Spec: docs/specs/doing/slice-3-rules-view.md, "Requests in words": the scheme id, the insurer ids and names, the
// record types and statuses in use, and the question form names. No rule body, case, or answer goes to the Worker.
// The rule ids and the other scheme ids stay in the browser. checkViewRequest uses them there.

export type RulesRequestInsurer = { id: number; name: string };

export type RulesRequestContext = {
  schemeId: number;
  // The named insurers of the scheme and the insurer ids in use on the rules. 0 is any insurer.
  insurers: RulesRequestInsurer[];
  recordTypes: string[];
  statuses: string[];
  formNames: string[];
};

// The keys in the order that the prompt sends them.
export const RULES_REQUEST_CONTEXT_KEYS = ["schemeId", "insurers", "recordTypes", "statuses", "formNames"] as const;

const INSURER_KEYS = ["id", "name"] as const;

// The longest name, record type, status, or form name. A longer value is not a label, so the reader refuses it.
const MAX_TEXT_CHARS = 200;
const CONTROL = /[\u0000-\u001f\u007f]/;

export type ReadRulesRequestContextResult = { ok: true; context: RulesRequestContext } | { ok: false; message: string };

// The reader is strict: each object must have exactly its keys, and each value its type. It has no count limit. The
// body limit of the act route and the estimate of the model window apply. A message is fixed text with a position,
// and never holds a value or a key from the input. It never throws on JSON input.

type Fields = Record<string, unknown>;

class Refusal {
  constructor(readonly message: string) {}
}

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The object, when it has exactly these keys. Else a refusal.
function exact(value: unknown, keys: readonly string[], at: string): Fields {
  if (!isRecord(value)) throw new Refusal(`${at} must be an object.`);
  const found = Object.keys(value);
  if (found.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key)))
    throw new Refusal(`${at} must hold exactly these keys: ${keys.join(", ")}.`);
  return value;
}

function list(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) throw new Refusal(`${at} must be a list.`);
  return value;
}

// A label: text that is not blank, with no control character, and no more than MAX_TEXT_CHARS characters.
function label(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > MAX_TEXT_CHARS || CONTROL.test(value))
    throw new Refusal(`${at} must be text that is not blank, with no control character and no more than ${MAX_TEXT_CHARS} characters.`);
  return value;
}

function id(value: unknown, min: number, at: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) throw new Refusal(`${at} must be a whole number from ${min}.`);
  return value;
}

function labels(value: unknown, at: string): string[] {
  return list(value, at).map((item, index) => label(item, `${at} item ${index + 1}`));
}

function readInsurers(value: unknown): RulesRequestInsurer[] {
  const insurers = list(value, "context insurers").map((item, index) => {
    const at = `context insurer ${index + 1}`;
    const fields = exact(item, INSURER_KEYS, at);
    return { id: id(fields.id, 0, `${at} id`), name: label(fields.name, `${at} name`) };
  });
  if (new Set(insurers.map((insurer) => insurer.id)).size !== insurers.length) throw new Refusal("context insurers must not repeat an id.");
  return insurers;
}

// Read the context of a rules request. The result is a new object with only the known keys, in their order.
export function readRulesRequestContext(value: unknown): ReadRulesRequestContextResult {
  try {
    const fields = exact(value, RULES_REQUEST_CONTEXT_KEYS, "context");
    return {
      ok: true,
      context: {
        schemeId: id(fields.schemeId, 1, "context schemeId"),
        insurers: readInsurers(fields.insurers),
        recordTypes: labels(fields.recordTypes, "context recordTypes"),
        statuses: labels(fields.statuses, "context statuses"),
        formNames: labels(fields.formNames, "context formNames"),
      },
    };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, message: "context could not be read." };
  }
}
