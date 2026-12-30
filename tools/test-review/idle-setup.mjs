// The counters of idle.config.mjs, for one test file.
import { afterAll } from "vitest";

const { appendFileSync } = process.getBuiltinModule("node:fs");
const out = process.env.IDLE_OUT;
const hits = new Set();
const loops = {};
let known = [];

globalThis.__idle = {
  hit: (id) => void hits.add(id),
  know: (list) => void (known = list),
  // Counts how often the loop starts, and how often it has no item. A list keeps its identity.
  list(id, items) {
    const count = (loops[id] ??= { runs: 0, empty: 0 });
    count.runs += 1;
    const size = items?.length ?? items?.size;
    if (size === 0) count.empty += 1;
    if (size !== undefined) return items;
    return (function* () {
      let any = false;
      for (const item of items) {
        any = true;
        yield item;
      }
      if (!any) count.empty += 1;
    })();
  },
};

afterAll(() => appendFileSync(out, `${JSON.stringify({ known, hits: [...hits], loops })}\n`));
