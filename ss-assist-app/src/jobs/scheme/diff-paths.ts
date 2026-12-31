import type { RecordValues } from "../../domain/proposal";

// The paths in the order of the diff. Each record keeps the order of the diff, and an added item is in after only,
// and a removed item is in before only. The merge keeps the order of both records.
export function diffPaths(before: RecordValues, after: RecordValues): string[] {
  const left = Object.keys(before);
  const right = Object.keys(after);
  const inLeft = new Set(left);
  const inRight = new Set(right);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) {
      out.push(left[i]);
      i += 1;
      j += 1;
    } else if (i < left.length && !inRight.has(left[i])) {
      out.push(left[i]);
      i += 1;
    } else if (j < right.length && !inLeft.has(right[j])) {
      out.push(right[j]);
      j += 1;
    } else {
      // The two records give the shared paths in another order. Keep the rest of each record in its own order.
      for (const path of [...left.slice(i), ...right.slice(j)]) if (!out.includes(path)) out.push(path);
      break;
    }
  }
  return out;
}
