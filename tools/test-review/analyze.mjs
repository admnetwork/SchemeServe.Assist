// Static analysis of vitest files with the TypeScript parser. Usage: node analyze.mjs <appdir> <out.json> < files.txt
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const app = resolve(process.argv[2]);
const require = createRequire(app + "/package.json");
const ts = require("typescript");
const files = readFileSync(0, "utf8").split("\n").filter(Boolean);
const out = [];
const short = (s, n) => { s = s.replace(/\s+/g, " "); return s.length > n ? s.slice(0, n) + "…" : s; };

function rootName(expr) {
  // it, it.each, it.each(...)(...), it.skipIf(x)(...), test.only ...
  let e = expr; const mods = [];
  for (;;) {
    if (ts.isCallExpression(e)) { mods.push("()"); e = e.expression; }
    else if (ts.isPropertyAccessExpression(e)) { mods.push(e.name.text); e = e.expression; }
    else if (ts.isTaggedTemplateExpression(e)) { mods.push("``"); e = e.tag; }
    else break;
  }
  return ts.isIdentifier(e) ? { name: e.text, mods: mods.reverse() } : undefined;
}
function expectChain(node) {
  // node is a CallExpression: maybe expect(x).not.toBe(y) ; return {arg, chain[], matcher, margs}
  if (!ts.isCallExpression(node)) return;
  let e = node.expression; const chain = [];
  if (!ts.isPropertyAccessExpression(e)) return;
  const matcher = e.name.text; e = e.expression;
  for (;;) {
    if (ts.isPropertyAccessExpression(e)) { chain.push(e.name.text); e = e.expression; }
    else break;
  }
  if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "expect") {
    return { call: e, chain: chain.reverse(), matcher };
  }
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && ts.isIdentifier(e.expression.expression) && e.expression.expression.text === "expect" && ["soft","poll"].includes(e.expression.name.text)) {
    return { call: e, chain: [e.expression.name.text, ...chain.reverse()], matcher };
  }
}
for (const f of files) {
  const text = readFileSync(resolve(app, f), "utf8");
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const tests = []; const helpers = {}; // helper fn name -> expect count
  const fileInfo = { file: f, lines: text.split("\n").length, env: /@vitest-environment jsdom/.test(text) ? "jsdom" : "node", tests, helpers,
    rawImports: [...text.matchAll(/from "([^"]+\?raw)"/g)].map((m) => m[1]), globRaw: /import\.meta\.glob\([^)]*raw/.test(text) || /query: "\?raw"/.test(text),
    viMock: (text.match(/\bvi\.mock\(/g) || []).length, fakeTimers: /useFakeTimers/.test(text), realTimers: (text.match(/setTimeout\(\s*\w*\s*,\s*[1-9]\d+\)|setTimeout\(resolve, [1-9]\d*\)/g) || []).length,
    readFile: /readFileSync|readFile\(/.test(text) };
  function collectExpects(body, acc) {
    const visit = (n, awaited) => {
      if (ts.isCallExpression(n)) {
        const ch = expectChain(n);
        if (ch) {
          const arg = ch.call.arguments[0];
          acc.push({ l: line(n), arg: arg ? short(arg.getText(sf), 90) : "", chain: ch.chain, m: ch.matcher, margs: short(n.arguments.map((a) => a.getText(sf)).join(", "), 90), awaited });
        }
      }
      const aw = ts.isAwaitExpression(n) || ts.isReturnStatement(n) || (ts.isArrowFunction(n) && !ts.isBlock(n.body));
      ts.forEachChild(n, (c) => visit(c, aw ? true : (ts.isCallExpression(n) || ts.isPropertyAccessExpression(n)) ? awaited : false));
    };
    visit(body, false);
  }
  function calledNames(body) {
    const names = new Set();
    const visit = (n) => { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) names.add(n.expression.text); ts.forEachChild(n, visit); };
    visit(body); return [...names];
  }
  const stack = []; const factors = [];
  const consts = {};
  const scan = (n) => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) { let i = n.initializer; while (ts.isAsExpression(i) || ts.isSatisfiesExpression(i) || ts.isParenthesizedExpression(i)) i = i.expression; if (ts.isArrayLiteralExpression(i)) consts[n.name.text] = i.elements.some((e) => ts.isSpreadElement(e)) ? -i.elements.length : i.elements.length; } ts.forEachChild(n, scan); };
  scan(sf);
  const eachCount = (call) => {
    // call = it.each(X) ; returns [count, dynamic]
    if (!ts.isCallExpression(call) || !call.arguments.length) return [1, true];
    let a = call.arguments[0]; while (ts.isAsExpression(a) || ts.isParenthesizedExpression(a)) a = a.expression;
    if (ts.isArrayLiteralExpression(a)) return [a.elements.length, a.elements.some((e) => ts.isSpreadElement(e))];
    if (ts.isIdentifier(a) && consts[a.text] !== undefined) return [Math.abs(consts[a.text]), consts[a.text] < 0];
    return [1, true];
  };
  function walk(n) {
    // helper functions with expects (top-level or in describe)
    if ((ts.isFunctionDeclaration(n) && n.name) || (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)))) {
      const acc = []; collectExpects(ts.isFunctionDeclaration(n) ? n : n.initializer, acc);
      if (acc.length) helpers[n.name.text] = acc.length;
    }
    if (ts.isCallExpression(n)) {
      const r = rootName(n.expression);
      if (r && ["it", "test", "describe"].includes(r.name) && n.arguments.length >= 1) {
        const titleNode = n.arguments[0];
        const title = ts.isStringLiteralLike(titleNode) ? titleNode.text : short(titleNode.getText(sf), 120);
        const isEach = r.mods.includes("each") || r.mods.includes("for");
        let eachArg = "";
        if (isEach && ts.isCallExpression(n.expression)) eachArg = short(n.expression.arguments.map((a) => a.getText(sf)).join(", "), 100);
        const fn = n.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
        const [ec, edyn] = isEach ? eachCount(n.expression) : [1, false];
        if (r.name === "describe") {
          stack.push(title + (isEach ? " [each]" : "")); factors.push([ec, edyn]); if (fn) ts.forEachChild(fn, walk); stack.pop(); factors.pop(); return;
        }
        const exps = []; if (fn) collectExpects(fn, exps);
        tests.push({ l: line(n), end: sf.getLineAndCharacterOfPosition(n.getEnd()).line + 1, title, describe: stack.join(" > "), mods: r.mods.filter((m) => m !== "()"), each: isEach, eachArg, n: factors.reduce((a, [c]) => a * c, ec), dyn: edyn || factors.some(([, d]) => d), exps, calls: fn ? calledNames(fn) : [], async: !!fn && !!(fn.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword), hasFn: !!fn });
        return;
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(sf);
  out.push(fileInfo);
}
writeFileSync(process.argv[3], JSON.stringify(out));
console.log(out.length, "files", out.reduce((a, f) => a + f.tests.length, 0), "static tests", out.reduce((a, f) => a + f.tests.reduce((b, t) => b + t.n, 0), 0), "expanded estimate", out.reduce((a, f) => a + f.tests.filter((t) => t.dyn).length, 0), "dynamic");
