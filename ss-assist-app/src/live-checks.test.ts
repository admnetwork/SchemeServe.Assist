import ts from "typescript";
import { describe, expect, it } from "vitest";

// Slice 13 Task 4: one rule decides if a session can write on live: isReadOnly in client/session.ts. Every other check
// reads readOnly of the session. This test fails on a new check that names live outside ALLOWED. It finds:
// - the text "live", also as a type or a case of a switch,
// - an array, such as the content of a Set, that has some of the four environment names and not all of them. An array
//   with "dev" alone is not such an array,
// - an object that has a key for some of the environments, or that gives live a different fixed value,
// - a use of ENVIRONMENTS.live,
// - two or more comparisons of one value with different environment names, joined by || or &&,
// - a switch with a case for two or more environment names.
// A list or an object of all four environments passes, because it does not single out live.
// It is a simple check. It does not find a name that the code builds, a regular expression, or a fixed URL. It does not
// find comparisons that are apart, such as two if statements, or a comparison with one other name, such as "dev".

const ALLOWED: Readonly<Record<string, string>> = {
  "./domain/environments.ts": "The table of the environments, and the set of the environments with real emails.",
  "./client/session.ts": "isReadOnly, the one rule for writes on live.",
  "./ui/parts/ConfirmBox.tsx": "liveNote, the text that a Confirm shows on live.",
  "./ui/synthetic/useIngestScore.ts": "It hides the test of the ingestion on live, because each check there saves a copy.",
  "./ui/ingest/IngestColumn.tsx": "It hides the sample submission on live, because each check there saves a copy.",
  "./ui/synthetic/useBulkCheck.ts": "It keeps the check of made-up answer sets off live, because each check there saves a copy.",
  "./domain/change/live-rule-patch.ts": "A safety rule for an error of Core.",
};

const NAMES = ["dev", "labs", "beta", "live"];
const sources = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"], { query: "?raw", import: "default", eager: true });

function textOf(node: ts.Node): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isLiteralTypeNode(node)) return textOf(node.literal);
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) return textOf(node.expression);
  return undefined;
}

function hasAll(names: readonly (string | undefined)[]): boolean {
  return NAMES.every((name) => names.includes(name));
}

function keyOf(property: ts.ObjectLiteralElementLike): string | undefined {
  const { name } = property;
  if (name === undefined) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  return ts.isComputedPropertyName(name) ? textOf(name.expression) : undefined;
}

// True for an object that treats live in its own way: a key for live and not for each other environment, or a fixed value
// for live that differs from the one fixed value of the others. An object with the key live alone counts only with the
// value true or false, because other data also uses the word, such as the live ratings.
function singlesOutLive(node: ts.ObjectLiteralExpression): boolean {
  const values = new Map(node.properties.map((property) => [keyOf(property), ts.isPropertyAssignment(property) ? property.initializer.getText() : undefined]));
  const named = NAMES.filter((name) => values.has(name));
  if (named.length === 0) return false;
  if (named.length === 1) return named[0] === "live" && ["true", "false"].includes(values.get("live") ?? "");
  if (named.length < NAMES.length) return true;
  const others = new Set(["dev", "labs", "beta"].map((name) => values.get(name)));
  return others.size === 1 && !others.has(values.get("live"));
}

const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);

function isJoin(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && (node.operatorToken.kind === ts.SyntaxKind.BarBarToken || node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken);
}

// Each comparison with an environment name in a chain of || and &&, as the compared value and the name.
function comparisons(node: ts.Node): [string, string][] {
  if (ts.isParenthesizedExpression(node)) return comparisons(node.expression);
  if (isJoin(node)) return [...comparisons(node.left), ...comparisons(node.right)];
  if (!ts.isBinaryExpression(node) || !EQUALITY.has(node.operatorToken.kind)) return [];
  const [left, right] = [textOf(node.left), textOf(node.right)];
  if (left !== undefined && NAMES.includes(left)) return [[node.right.getText(), left]];
  return right !== undefined && NAMES.includes(right) ? [[node.left.getText(), right]] : [];
}

// True when one value is compared with two or more environment names.
function comparesSome(node: ts.Node): boolean {
  const pairs = comparisons(node);
  return pairs.some(([value, name]) => pairs.some((other) => other[0] === value && other[1] !== name));
}

// The name gives the kind of the source. A generic function of a .ts file does not parse as .tsx, and the parser then
// loses the code after it.
function parse(name: string, text: string): ts.SourceFile {
  return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
}

function liveChecks(text: string, name = "source.tsx"): string[] {
  const file = parse(name, text);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isArrayLiteralExpression(node) || ts.isUnionTypeNode(node)) {
      const names = (ts.isArrayLiteralExpression(node) ? node.elements : node.types).map(textOf);
      // Every environment is there, so the list does not single out live.
      if (hasAll(names)) return;
      if (NAMES.filter((name) => names.includes(name)).length > 1) {
        found.push(node.getText());
        return;
      }
    }
    // The outermost chain only, so that one check gives one find.
    let outer = node.parent as ts.Node | undefined;
    while (outer && ts.isParenthesizedExpression(outer)) outer = outer.parent;
    if (isJoin(node) && !(outer && isJoin(outer)) && comparesSome(node)) found.push(node.getText());
    if (ts.isCaseBlock(node)) {
      const names = node.clauses.map((clause) => (ts.isCaseClause(clause) ? textOf(clause.expression) : undefined));
      if (NAMES.filter((name) => names.includes(name)).length > 1) found.push(node.parent.getText());
    }
    if (ts.isObjectLiteralExpression(node) && singlesOutLive(node)) found.push(node.getText());
    if (ts.isPropertyAccessExpression(node) && node.name.text === "live" && node.expression.getText() === "ENVIRONMENTS") found.push(node.getText());
    if (ts.isStringLiteralLike(node) && node.text === "live") found.push(node.parent.getText());
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

// A test that parses each source file takes about 2 s alone, and more than the default 5 s while other tests run.
const PARSES_ALL = 30_000;

describe("the checks that name live", () => {
  it("are in the allowed files only", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const uses = Object.entries(sources).flatMap(([path, text]) => (path in ALLOWED ? [] : liveChecks(text, path).map((use) => `${path}: ${use}`)));
    expect(uses).toEqual([]);
  }, PARSES_ALL);

  it("reads each source file with no parse error, so that no check is lost", () => {
    const errors = Object.entries(sources).filter(([path, text]) => (parse(path, text) as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length > 0);
    expect(errors.map(([path]) => path)).toEqual([]);
  }, PARSES_ALL);

  it("are in each allowed file, so that the list has no old entry", () => {
    for (const path of Object.keys(ALLOWED)) expect(liveChecks(sources[path] ?? "", path), path).not.toEqual([]);
  });

  it.each([
    'if (environment === "live") return;',
    'if ("live" === environment) return;',
    "if (environment !== 'live') return;",
    "if (`live` != environment) return;",
    'switch (environment) { case "live": break; }',
    'const OFF = new Set(["live"]);',
    'const ON = new Set<EnvironmentName>(["dev", "labs", "beta"]);',
    'const off = ["beta", "live"].includes(environment);',
    'const LIVE = "live" as const;',
    'const OFF = { live: true };',
    'const ON = { dev: true, labs: true, beta: true };',
    'const ON = { dev: true, labs: true, beta: true, live: false };',
    'const ON = { ["live"]: true };',
    'type Writable = "dev" | "labs" | "beta";',
    "if (base === ENVIRONMENTS.live.base) return;",
    'const view = <Panel off={environment === "live"} />;',
    'if (environment === "dev" || environment === "labs" || environment === "beta") return;',
    'if ("dev" !== environment && (ready && environment !== "labs")) return;',
    'switch (environment) { case "dev": case "labs": case "beta": return true; default: return false; }',
  ])("finds %s", (text) => {
    expect(liveChecks(text).length).toBeGreaterThan(0);
  });

  it.each([
    'const ALL = ["dev", "labs", "beta", "live"] as const;',
    'type Name = "dev" | "labs" | "beta" | "live";',
    'const HOSTS = { dev: "a", labs: "b", beta: "c", live: "d" };',
    'if (environment === "dev") return;',
    'if (environment === "dev" || ready) return;',
    'if (source === "dev" && target === "labs") return;',
    'switch (environment) { case "dev": return true; default: return false; }',
    "const ratings = { live: [], deleted: 0 };",
    "const { live } = ratings;",
    "// Never on live.",
    'const text = "Live is read only.";',
  ])("accepts %s", (text) => {
    expect(liveChecks(text)).toEqual([]);
  });
});
