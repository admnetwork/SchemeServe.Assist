// Prints the test files in which an expect() can be skipped: it is in a loop, a condition, or a function that is not the
// body of it, test, or describe. An expect() at the top level of a test always runs. Usage, from ss-assist-app/:
//   git ls-files | node ../tools/test-review/idle-files.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const ts = createRequire(join(process.cwd(), "package.json"))("typescript");
const files = readFileSync(0, "utf8").split("\n").filter((file) => /\.test\.tsx?$/.test(file));
const CONDITION = new Set([ts.SyntaxKind.IfStatement, ts.SyntaxKind.ConditionalExpression, ts.SyntaxKind.CatchClause, ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.ForInStatement, ts.SyntaxKind.WhileStatement, ts.SyntaxKind.BinaryExpression]);

function canSkip(node, source) {
  for (let up = node.parent; up; up = up.parent) {
    if (CONDITION.has(up.kind)) return true;
    if (ts.isFunctionLike(up)) {
      const call = up.parent;
      if (!ts.isCallExpression(call) || !/^(it|test|describe)\b/.test(call.expression.getText(source))) return true;
    }
  }
  return false;
}

for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) =>
    (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "expect" && canSkip(node, source)) || !!ts.forEachChild(node, (child) => visit(child) || undefined);
  if (visit(source)) console.log(file);
}
