// Records the checks that never run. It changes no test file: a plugin adds a counter to each expect() and to each loop
// that holds one, when vitest loads the file. The result is one JSON line for each test file in IDLE_OUT.
// Run it from ss-assist-app/ (see idle.py):  IDLE_OUT=<file> vitest run --config ../tools/test-review/idle.config.mjs --root .
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import base from "../../ss-assist-app/vitest.config.ts";

const app = join(import.meta.dirname, "../../ss-assist-app");
const ts = createRequire(join(app, "package.json"))("typescript");

function addCounters(code, file) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const edits = [];
  const known = [];
  const at = (node, kind) => {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart());
    const id = `${file}:${line + 1}:${character + 1}`;
    known.push([kind, id]);
    return JSON.stringify(id);
  };
  const put = (pos, text) => edits.push([pos, text]);
  const isExpect = (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "expect";
  const holds = (node) => isExpect(node) || !!ts.forEachChild(node, (child) => holds(child) || undefined);
  const visit = (node) => {
    if (isExpect(node)) {
      put(node.expression.getStart(), `(globalThis.__idle.hit(${at(node, "expect")}), `);
      put(node.expression.getEnd(), ")");
    } else if (ts.isForOfStatement(node) && !node.awaitModifier && holds(node.statement)) {
      put(node.expression.getStart(), `globalThis.__idle.list(${at(node, "loop")}, (`);
      put(node.expression.getEnd(), "))");
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "forEach" && node.arguments.some(holds)) {
      put(node.expression.expression.getStart(), `globalThis.__idle.list(${at(node, "loop")}, (`);
      put(node.expression.expression.getEnd(), "))");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // The later edit of the same position goes inside the earlier one, so keep the order of the visit.
  let out = "";
  let last = 0;
  for (const [pos, text] of edits.map((edit, index) => [...edit, index]).sort((a, b) => a[0] - b[0] || a[2] - b[2])) {
    out += code.slice(last, pos) + text;
    last = pos;
  }
  return `${out}${code.slice(last)}\nglobalThis.__idle?.know(${JSON.stringify(known)});\n`;
}

export default {
  ...base,
  plugins: [
    ...(base.plugins ?? []),
    {
      name: "idle-checks",
      enforce: "pre",
      transform(code, id) {
        const [path, query] = id.split("?");
        if (query || !/\.test\.tsx?$/.test(path) || !path.startsWith(app)) return null;
        return { code: addCounters(code, relative(app, path)), map: null };
      },
    },
  ],
  test: { ...base.test, fsModuleCache: false, setupFiles: [...base.test.setupFiles, join(import.meta.dirname, "idle-setup.mjs")] },
};
