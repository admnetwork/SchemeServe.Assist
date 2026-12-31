import { useState, type ReactNode } from "react";

// What Assist sent and what it read back (slice 19, I9 and Q11). Each difference shows first. The matches come after them, behind
// a control. The import and the quote use it.
const MATCHES_STEP = 100;

export type ReadBackLine = { item: ReactNode; sent: string; stored: string; matches: boolean };

type ReadBackTableProps = {
  label: string;
  // The heads of the item, of the value that Assist sent, and of the value that it read.
  heads: readonly [string, string, string];
  // The words for one row and for more rows, such as "value that matches" and "values that match".
  one: string;
  many: string;
  rows: readonly ReadBackLine[];
};

export function ReadBackTable({ label, heads, one, many, rows }: ReadBackTableProps) {
  const [shown, setShown] = useState(0);
  const differ = rows.filter(({ matches }) => !matches);
  const same = rows.filter(({ matches }) => matches);
  const left = Math.max(0, same.length - shown);
  const next = Math.min(MATCHES_STEP, left);
  const visible = [...differ, ...same.slice(0, shown)];
  const count = (n: number) => (n === 1 ? one : `${n} ${many}`);
  return (
    <>
      {visible.length > 0 && (
        <div className="export-table read-back">
          <table aria-label={label}>
            <thead>
              <tr>
                {heads.map((head) => (
                  <th key={head} scope="col">
                    {head}
                  </th>
                ))}
                <th scope="col">Comparison</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row, index) => (
                <tr key={index}>
                  <td>{row.item}</td>
                  <td>
                    <div className="read-back__value">{row.sent}</div>
                  </td>
                  <td>
                    <div className="read-back__value">{row.stored}</div>
                  </td>
                  <td className={row.matches ? "read-back__same" : "read-back__differs"}>{row.matches ? "Matches" : "Differs"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {left > 0 && (
        <button type="button" className="export-link" onClick={() => setShown(shown + next)}>
          {next === same.length ? `Show the ${count(same.length)}` : next === left ? `Show the other ${count(left)}` : `Show ${next} of the ${left.toLocaleString("en-GB")} ${many}`}
        </button>
      )}
    </>
  );
}
