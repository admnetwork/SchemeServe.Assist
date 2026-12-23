import ts from "typescript";
import { describe, expect, it } from "vitest";

// Slice 14, "The rule exception": the Worker has exactly one call of the global fetch, in usage/arden-sink.ts.
// A call through a binding, such as env.ASSETS.fetch, does not count. A handler or a type member named fetch does not count.
// Do not weaken this test when a binding call trips it.

const sources = import.meta.glob<string>(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true });

const GLOBAL_OBJECTS = new Set(["globalThis", "self", "window", "global"]);

// Each use of the global fetch in a source: a call, an alias, or a member of a global object.
function globalFetches(text: string): string[] {
  const file = ts.createSourceFile("source.ts", text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === "fetch") {
      const parent = node.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
        if (ts.isIdentifier(parent.expression) && GLOBAL_OBJECTS.has(parent.expression.text)) found.push(parent.getText());
      } else if (!isMemberName(node)) {
        found.push(parent.getText());
      }
    }
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && GLOBAL_OBJECTS.has(node.expression.text)) {
      found.push(node.getText());
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function isMemberName(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (
    (ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isPropertySignature(parent) || ts.isPropertyAssignment(parent)) &&
    parent.name === node
  );
}

describe("the global fetch in the Worker", () => {
  it("is called once, in usage/arden-sink.ts", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10);
    const uses = Object.entries(sources).flatMap(([path, text]) => globalFetches(text).map((use) => [path, use]));
    expect(uses).toEqual([["./usage/arden-sink.ts", "fetch(url, init)"]]);
  });

  it.each([
    ["fetch(url)", 1],
    ["const send = fetch;", 1],
    ["globalThis.fetch(url)", 1],
    ["self['fetch'](url)", 1],
    ["env.ASSETS.fetch(request)", 0],
    ["env.API.fetch(request)", 0],
    ["export default { async fetch(request: Request) {} }", 0],
    ["type Binding = { fetch(request: Request): Promise<Response> }", 0],
    ["// fetch(url)", 0],
  ])("reads %s", (text, count) => {
    expect(globalFetches(text)).toHaveLength(count);
  });
});
