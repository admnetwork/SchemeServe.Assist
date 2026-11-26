import type { ViewRequest } from "../src/domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../src/domain/rules/view-request-schema";

// A small check of VIEW_REQUEST_SCHEMA against a ViewRequest, for tests in src/ and in eval/.
export type Variant = { type: string; description?: string; properties: Record<string, Record<string, unknown>>; required: string[]; additionalProperties: boolean };

export const variants = VIEW_REQUEST_SCHEMA.anyOf as unknown as Variant[];

export function kindOf(variant: Variant): string {
  return (variant.properties.kind?.enum as string[])[0]!;
}

export function modeOf(variant: Variant): string | undefined {
  return (variant.properties.mode?.enum as string[] | undefined)?.[0];
}

// The variant of a request: the same kind, and for insurer-change the same mode.
export function variantOf(request: ViewRequest): Variant | undefined {
  return variants.find((variant) => kindOf(variant) === request.kind && (request.kind !== "insurer-change" || modeOf(variant) === request.mode));
}

// A small check of the keywords that the schema uses: type, enum, anyOf, properties, required, additionalProperties.
function matches(schema: Record<string, unknown>, value: unknown): boolean {
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as Record<string, unknown>[]).some((item) => matches(item, value));
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) return false;
  switch (schema.type) {
    case "string":
      return typeof value === "string" && value.length >= ((schema.minLength as number | undefined) ?? 0);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    default:
      return false;
  }
}

export function accepts(variant: Variant, request: ViewRequest): boolean {
  const fields = request as Record<string, unknown>;
  if (!variant.required.every((key) => key in fields)) return false;
  return Object.entries(fields).every(([key, value]) => variant.properties[key] !== undefined && matches(variant.properties[key]!, value));
}
