import type { RecordValues } from "../domain/proposal";
import { diffPaths } from "../jobs/scheme/diff-paths";

// The diff rows of a save step: one row for each changed item, with its path in mono, the value before, and the
// value after. Both values come from the question set, never from model text. A removed question shows its whole
// before value, and an added question its whole after value. Text from Core shows as plain text only.

const NOT_SET = "Not set";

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
        {diffPaths(left, right).map((path) => (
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
