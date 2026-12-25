// Makes small breaks in one source file, one at a time, and lists the breaks that its own tests do not catch. Run it from ss-assist-app/:
//   node ../tools/test-review/break.mjs src/domain/rules/compare.ts [--list] [--jobs 2]
// Each break runs against the test file beside the source, and then against each other test file that imports the source and needs no
// page (no jsdom). A trial also ran every test file that reaches the source. That took 872 s for one source file, and it caught 5 more of 95
// breaks. So a break in the list can have a test that reaches the source through another file.
import { spawn } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";

const root = process.cwd();
const ts = createRequire(join(root, "package.json"))("typescript");
const K = ts.SyntaxKind;
const TIME_LIMIT = 60_000;

const SWAP = new Map([[K.LessThanToken, "<="], [K.LessThanEqualsToken, "<"], [K.GreaterThanToken, ">="], [K.GreaterThanEqualsToken, ">"],
  [K.EqualsEqualsEqualsToken, "!=="], [K.ExclamationEqualsEqualsToken, "==="], [K.MinusToken, "+"], [K.AsteriskToken, "/"]]);
// A call that can go: the list then keeps the items, or their order, that the call changes.
const DROP = new Set(["filter", "sort", "reverse", "slice", "trim", "toLowerCase"]);
const TURN = new Map([["some", "every"], ["every", "some"], ["min", "max"], ["max", "min"]]);

export function breaksOf(code, file) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const add = (node, start, end, text, what) => {
    const line = source.getLineAndCharacterOfPosition(start).line + 1;
    found.push({ line, what, edit: [start, end, text], old: code.slice(start, end).replace(/\s+/g, " ").slice(0, 90), text: text.replace(/\s+/g, " ").slice(0, 90) });
  };
  const all = (node, text, what) => add(node, node.getStart(source), node.getEnd(), text, what);
  const leaves = (node) => ts.isReturnStatement(node) || ts.isThrowStatement(node) || ts.isContinueStatement(node) || ts.isBreakStatement(node) || (ts.isBlock(node) && node.statements.some(leaves));
  const visit = (node) => {
    // Types and error texts change no behaviour that matters here.
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) return;
    if (ts.isIfStatement(node)) {
      all(node.expression, "false", leaves(node.thenStatement) ? "guard removed" : "branch never runs");
      if (!leaves(node.thenStatement)) all(node.expression, "true", "branch always runs");
    } else if (ts.isConditionalExpression(node)) {
      all(node.condition, "true", "always the first choice");
      all(node.condition, "false", "always the second choice");
    } else if (ts.isBinaryExpression(node)) {
      const { operatorToken: op, left, right } = node;
      if (op.kind === K.AmpersandAmpersandToken || op.kind === K.BarBarToken) {
        all(node, left.getText(source), "second condition removed");
        all(node, right.getText(source), "first condition removed");
      } else if (op.kind === K.QuestionQuestionToken) all(node, `(${left.getText(source)})!`, "default removed");
      else if (SWAP.has(op.kind)) all(op, SWAP.get(op.kind), "comparison or sign changed");
      else if (op.kind === K.PlusToken && (ts.isNumericLiteral(left) || ts.isNumericLiteral(right))) all(op, "-", "sign changed");
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression } = node.expression;
      if (DROP.has(name.text)) add(node, expression.getEnd(), node.getEnd(), "", `.${name.text}() removed`);
      if (TURN.has(name.text)) all(name, TURN.get(name.text), `.${name.text}() turned around`);
    } else if (ts.isSpreadElement(node) && node.parent.elements?.length > 1) all(node, "...[]", "part of a list lost");
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// Runs vitest with the breaks, on one worker at low priority. It gives the failed test files, or ["time limit"].
function run(file, breaks, args) {
  const dir = mkdtempSync(join(tmpdir(), "break-"));
  const out = join(dir, "out.json");
  const child = spawn("nice", ["-n", "19", process.execPath, "node_modules/vitest/vitest.mjs", ...args, "--config", "../tools/test-review/break.config.mjs", "--root", ".",
    "--maxWorkers=1", "--reporter=json", `--outputFile=${out}`], { cwd: root, stdio: "ignore", detached: true, env: { ...process.env, BREAK_EDITS: JSON.stringify({ file, edits: breaks.map(({ edit }) => edit) }) } });
  let late = false;
  const timer = setTimeout(() => ((late = true), process.kill(-child.pid, "SIGKILL")), TIME_LIMIT);
  return new Promise((resolve) => child.on("close", () => {
    clearTimeout(timer);
    const result = !late && existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : undefined;
    rmSync(dir, { recursive: true, force: true });
    if (!result) return resolve({ failed: [late ? "time limit" : "no result"] });
    resolve({ failed: result.testResults.filter(({ status }) => status !== "passed").map(({ name }) => name.slice(root.length + 1)) });
  }));
}

function importers(file) {
  const target = file.replace(/\.tsx?$/, "");
  return globSync("{src,eval,test}/**/*.test.{ts,tsx}").filter((test) => {
    const code = readFileSync(test, "utf8");
    if (code.includes("@vitest-environment jsdom")) return false;
    return [...code.matchAll(/from "(\.[^"?]+)"/g)].some(([, path]) => normalize(join(dirname(test), path)) === target);
  });
}

async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await work(item);
  }));
}

if (process.argv[1] === import.meta.filename) {
  const [file, ...flags] = process.argv.slice(2);
  const jobs = Number(flags[flags.indexOf("--jobs") + 1]) || 2;
  const breaks = breaksOf(readFileSync(file, "utf8"), file);
  const show = (item) => console.log(`  ${file}:${item.line} ${item.what}: ${item.old} -> ${item.text || "(nothing)"}`);
  if (flags.includes("--list")) {
    breaks.forEach(show);
    console.log(breaks.length, "breaks");
    process.exit(0);
  }
  const own = file.replace(/(\.tsx?)$/, ".test$1");
  const all = importers(file);
  const others = all.filter((test) => test !== own);
  if (all.length === 0) throw new Error(`No test file imports ${file}.`);
  const clean = await run(file, [], ["run", ...all]);
  if (clean.failed.length) throw new Error(`The tests fail with no break: ${clean.failed}`);
  const start = Date.now();
  const missed = [];
  let late = 0;
  await pool(breaks, jobs, async (item) => {
    let { failed } = all.includes(own) ? await run(file, [item], ["run", own, "--bail=1"]) : { failed: [] };
    if (failed.length === 0 && others.length > 0) ({ failed } = await run(file, [item], ["run", ...others, "--bail=1"]));
    if (failed.length === 0) missed.push(item);
    if (failed[0] === "time limit") late += 1;
  });
  console.log(`${breaks.length} breaks. ${all.length} test files caught ${breaks.length - missed.length} (${late} by the time limit) and missed ${missed.length}, in ${Math.round((Date.now() - start) / 1000)} s.`);
  missed.sort((a, b) => a.line - b.line).forEach(show);
}
