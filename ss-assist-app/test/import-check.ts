import { builtinModules } from "node:module";
import ts from "typescript";

// Three checks of the source text of src/:
// - violations: find imports in a src/domain file that reach client, worker, ui, or jobs.
// - tokenViolations: find a use of token-access in src/ui or src/jobs (src/client/token-access.test.ts).
// - nodeViolations: find Node in any source file of src/ (src/node-free.test.ts).
// Each returns one message for each find. An empty list means the file is clean.

const FORBIDDEN = ["src/client", "src/worker", "src/ui", "src/jobs"];

// A string literal: double quotes, single quotes, or a template literal.
const LITERAL = /^\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`)/;

// Read a literal at the start of text. A template literal with an interpolation is not a literal.
function readLiteral(text: string): { value: string; length: number } | undefined {
  const match = LITERAL.exec(text);
  if (!match) return undefined;
  const value = match[1] ?? match[2] ?? match[3] ?? "";
  if (match[3] !== undefined && value.includes("${")) return undefined;
  return { value, length: match[0].length };
}

// Resolve a specifier from a file in src/domain to a path from the package root.
// Remove a query, a leading "!" of a glob, and a file extension.
export function resolveFromDomain(file: string, specifier: string): string {
  let spec = specifier.split("?")[0].replace(/^!/, "");
  let parts: string[];
  if (spec.startsWith("/")) {
    parts = [];
    spec = spec.slice(1);
  } else if (spec.startsWith(".")) {
    parts = ["src", "domain", ...file.split("/").slice(1, -1)];
  } else {
    return spec.replace(/\.[cm]?[jt]sx?$/, "");
  }
  for (const part of spec.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/").replace(/\.[cm]?[jt]sx?$/, "");
}

function isForbidden(path: string): boolean {
  return FORBIDDEN.some((dir) => path === dir || path.startsWith(`${dir}/`));
}

export function violations(file: string, source: string): string[] {
  const found: string[] = [];
  const check = (specifier: string): void => {
    if (isForbidden(resolveFromDomain(file, specifier))) found.push(`${file}: ${specifier}`);
  };

  // Static imports and re-exports.
  for (const match of source.matchAll(/\b(?:from|import)\s*(["'])([^"'\n]*)\1/g)) check(match[2]);

  // Dynamic imports. The argument must be a literal.
  for (const match of source.matchAll(/\bimport\s*\(/g)) {
    const literal = readLiteral(source.slice((match.index ?? 0) + match[0].length));
    if (literal) check(literal.value);
    else found.push(`${file}: import() with an argument that is not a literal`);
  }

  // import.meta.glob. A glob may only match files in src/domain.
  for (const match of source.matchAll(/\bimport\.meta\.glob(?:Eager)?\s*(?:<[^>()]*>)?\s*\(/g)) {
    const rest = source.slice((match.index ?? 0) + match[0].length);
    const patterns: string[] = [];
    const single = readLiteral(rest);
    if (single) patterns.push(single.value);
    else {
      const array = /^\s*\[([^\]]*)\]/.exec(rest);
      if (!array) {
        found.push(`${file}: import.meta.glob with a pattern that is not a literal`);
        continue;
      }
      let items = array[1];
      for (let item = readLiteral(items); item; item = readLiteral(items)) {
        patterns.push(item.value);
        items = items.slice(item.length).replace(/^\s*,/, "");
      }
      if (items.trim() !== "") found.push(`${file}: import.meta.glob with a pattern that is not a literal`);
    }
    for (const pattern of patterns) {
      const path = resolveFromDomain(file, pattern);
      if (!path.startsWith("src/domain/")) found.push(`${file}: glob ${pattern}`);
    }
  }

  // new URL(specifier, import.meta.url). The specifier must be a literal.
  for (const match of source.matchAll(/\bnew\s+URL\s*\(([^)]*)import\.meta\.url/g)) {
    const literal = readLiteral(match[1]);
    if (literal) check(literal.value);
    else found.push(`${file}: new URL with a specifier that is not a literal`);
  }

  return found;
}

// Finds each file that names token-access. Only src/client may use it.
export function tokenViolations(files: Readonly<Record<string, string>>): string[] {
  return Object.keys(files).filter((file) => /token-access/.test(files[file]!));
}

// The Node built-in modules, without the "node:" prefix. A subpath such as "fs/promises" counts as its module.
const NODE_BUILTINS: ReadonlySet<string> = new Set(builtinModules.map((name) => name.replace(/^node:/, "")));

// The Node globals. A reference to one of them is a use of Node.
const NODE_GLOBALS: ReadonlySet<string> = new Set(["process", "Buffer", "__dirname", "__filename", "global", "require"]);

// The names of the global object. globalThis.process and globalThis["process"] are a use of Node.
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(["globalThis", "window", "self"]);

function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith("node:")) return true;
  return NODE_BUILTINS.has(specifier.split("/")[0] ?? "");
}

// True when the identifier is a name that declares or labels something, not a reference to a global: a property name,
// a member name, a declared name, or the name of an import or an export.
function isNotReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node || parent.name === node;
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isEnumMember(parent) ||
    ts.isVariableDeclaration(parent) ||
    ts.isParameter(parent) ||
    ts.isFunctionDeclaration(parent) ||
    ts.isClassDeclaration(parent) ||
    ts.isInterfaceDeclaration(parent) ||
    ts.isTypeAliasDeclaration(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isImportEqualsDeclaration(parent) ||
    ts.isJsxAttribute(parent) ||
    ts.isLabeledStatement(parent)
  ) {
    return (parent as { name?: ts.Node }).name === node || (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) ? parent.propertyName === node : false);
  }
  return false;
}

function stringValue(node: ts.Node | undefined): string | undefined {
  return node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
}

// Find Node in a source file of src/: an import of a Node built-in, a require call, or a reference to a Node global
// such as process or Buffer, also through globalThis. The browser and the Worker have no Node runtime. The TypeScript
// scanner reads the file, so a name in a string or a comment passes, and so does a property name. Return one message
// for each find. An empty list means the file is clean.
export function nodeViolations(file: string, source: string): string[] {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const found: string[] = [];
  const report = (what: string): void => {
    found.push(`${file}: ${what}`);
  };
  const checkSpecifier = (specifier: string | undefined): void => {
    if (specifier !== undefined && isNodeBuiltin(specifier)) report(specifier);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) checkSpecifier(stringValue(node.moduleSpecifier));
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      report(`import = require(${stringValue(node.moduleReference.expression) ?? "…"})`);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      checkSpecifier(stringValue(node.arguments[0]));
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      checkSpecifier(stringValue(node.argument.literal));
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && GLOBAL_OBJECTS.has(node.expression.text)) {
      if (NODE_GLOBALS.has(node.name.text)) report(`${node.expression.text}.${node.name.text}`);
    } else if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && GLOBAL_OBJECTS.has(node.expression.text)) {
      const name = stringValue(node.argumentExpression);
      if (name !== undefined && NODE_GLOBALS.has(name)) report(`${node.expression.text}["${name}"]`);
    } else if (ts.isIdentifier(node) && NODE_GLOBALS.has(node.text) && !isNotReference(node)) {
      report(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}
