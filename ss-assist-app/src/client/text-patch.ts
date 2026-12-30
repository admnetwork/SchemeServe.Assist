// The JSON Patch of a token change in an endorsement or an email template, slice 15 Task 9: pairs of a test of the text
// before and a replace with the new text, on the same text field. Core accepts test (BaseApi/Extensions/
// JsonPatchDocumentExtension.cs:75-85). Core validates the patch on a copy of the record before it applies it (:29-36,
// :88-95). So a failed test throws before the write, Core writes nothing, and the answer is 400
// (BaseApi/Middleware/ExceptionWriter.cs:141-144).
export type TextPatchOp = { op: "test" | "replace"; path: string; value: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// True when the patch is one or more pairs of a test and a replace, each pair on one path of paths, and each path once.
export function isTextPatch(ops: readonly TextPatchOp[], paths: ReadonlySet<string>): boolean {
  if (ops.length === 0 || ops.length % 2 !== 0) return false;
  const valid = (item: unknown, op: "test" | "replace"): item is TextPatchOp =>
    isObject(item) && item.op === op && typeof item.path === "string" && paths.has(item.path) && typeof item.value === "string" && Object.keys(item).length === 3;
  const seen = new Set<string>();
  for (let at = 0; at < ops.length; at += 2) {
    const test = ops[at];
    const replace = ops[at + 1];
    if (!valid(test, "test") || !valid(replace, "replace") || test.path !== replace.path || seen.has(test.path)) return false;
    seen.add(test.path);
  }
  return true;
}
