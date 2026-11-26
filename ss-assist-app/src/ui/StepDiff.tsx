import type { RecordValues } from "../domain/proposal";

// The diff rows of a save step: one row for each changed item, with its path in mono, the value before, and the
// value after. Both values come from the question set, never from model text. A removed question shows its whole
// before value, and an added question its whole after value. Text from Core shows as plain text only.

const NOT_SET = "Not set";

// The paths in the order of the diff. Each record keeps the order of the diff, and an added item is in after only,
// and a removed item is in before only. The merge keeps the order of both records.
function paths(before: RecordValues, after: RecordValues): string[] {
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

// One value of a diff row or a read-back row. Part 4 also uses it.
export function Value({ value, present }: { value: unknown; present: boolean }) {
  if (!present || value === undefined) return <span className="step-diff__none">{NOT_SET}</span>;
  if (typeof value === "string") return <span className="step-diff__text">{value}</span>;
  // A long value scrolls inside the pre, so the pre takes focus for a keyboard user.
  return (
    <pre className="step-diff__json" tabIndex={0}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

// The table scrolls inside a named region, so the region takes focus for a keyboard user.
export function StepDiff({ n, before, after }: { n: number; before: RecordValues | null; after: RecordValues | null }) {
  const left = before ?? {};
  const right = after ?? {};
  return (
    <div className="step-diff__scroll" role="region" aria-label={`Changes in step ${n}`} tabIndex={0}>
      <table className="step-diff">
      <thead>
        <tr>
          <th scope="col">Path</th>
          <th scope="col">Before</th>
          <th scope="col">After</th>
        </tr>
      </thead>
      <tbody>
        {paths(left, right).map((path) => (
          <tr key={path}>
            <td>
              <code className="step-diff__path">{path}</code>
            </td>
            <td>
              <Value value={left[path]} present={Object.hasOwn(left, path)} />
            </td>
            <td>
              <Value value={right[path]} present={Object.hasOwn(right, path)} />
            </td>
          </tr>
        ))}
      </tbody>
      </table>
    </div>
  );
}
