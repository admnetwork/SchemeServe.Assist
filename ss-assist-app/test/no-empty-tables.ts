import { describe, it, test } from "vitest";

// vitest makes no test for an empty table, and reports a pass: it.each([])("...") proves nothing. Many tables come from a list
// of the product, such as a filter over a map. So this setup file throws for an empty table of it, test, or describe.
// A table that can be empty for a good reason, such as saved files that are not on each machine, uses mayBeEmpty.

const allowed = new WeakSet<object>();

/** Marks a table that can be empty for a good reason. Give the reason in a comment. */
export function mayBeEmpty<T extends readonly unknown[]>(table: T): T {
  allowed.add(table);
  return table;
}

type Table = (this: unknown, cases: unknown, ...rest: unknown[]) => unknown;

function refuseEmpty(api: object): void {
  const own = api as Record<"each" | "for", Table>;
  for (const name of ["each", "for"] as const) {
    const real = own[name];
    own[name] = function (cases, ...rest) {
      if (Array.isArray(cases) && cases.length === 0 && !allowed.has(cases)) {
        throw new Error(`The table of .${name} is empty, so no test runs. Fix the list, or mark it with mayBeEmpty (test/no-empty-tables.ts).`);
      }
      return real.call(this, cases, ...rest);
    };
  }
}

for (const api of new Set<object>([it, test, describe])) refuseEmpty(api);
