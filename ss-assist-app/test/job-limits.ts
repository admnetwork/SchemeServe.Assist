import ts from "typescript";
import { posix } from "node:path";

// The limits between the job modules and the views (slice 19 Task 4). Each path starts at the package root, such as
// "src/jobs/off.ts". Each function returns one message for each fault. An empty list means that there is no fault.

// The view files of each panel that is not split yet.
export type PanelList = Readonly<Record<string, readonly string[]>>;

type Link = { target: string; runtime: boolean };

const NOT_LITERAL = "import with a name that is not a literal";

const textOf = (node: ts.Node | undefined): string | undefined => (node !== undefined && ts.isStringLiteralLike(node) ? node.text : undefined);

// Resolves a relative or a root specifier to a path from the package root. A package name stays as it is.
function resolve(file: string, specifier: string): string {
  const path = specifier.split("?")[0]!.replace(/^!/, "");
  if (path.startsWith("/")) return posix.normalize(path.slice(1));
  return path.startsWith(".") ? posix.join(posix.dirname(file), path) : path;
}

const isIn = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`);

// A pattern reaches a folder when its part before the first wildcard is in the folder, or is above it.
function reaches(target: string, folder: string): boolean {
  const wildcard = target.search(/[*?{[(]/);
  return wildcard < 0 ? isIn(target, folder) : isIn(target, folder) || `${folder}/`.startsWith(target.slice(0, wildcard));
}

// With "import { type A }", TypeScript removes the import. So such an import gives no runtime value.
function isRuntimeImport({ importClause }: ts.ImportDeclaration): boolean {
  if (importClause === undefined) return true;
  if (importClause.isTypeOnly) return false;
  const { name, namedBindings } = importClause;
  if (name !== undefined || namedBindings === undefined || ts.isNamespaceImport(namedBindings)) return true;
  return namedBindings.elements.some(({ isTypeOnly }) => !isTypeOnly);
}

function isRuntimeExport({ isTypeOnly, exportClause }: ts.ExportDeclaration): boolean {
  if (isTypeOnly) return false;
  return exportClause === undefined || !ts.isNamedExports(exportClause) || exportClause.elements.some((item) => !item.isTypeOnly);
}

// Each link of a file to another module: import, export from, import(), a type import, import.meta.glob, and new URL.
function linksOf(file: string, source: string): { links: Link[]; unknown: boolean } {
  const links: Link[] = [];
  let unknown = false;
  const add = (node: ts.Node | undefined, runtime: boolean): void => {
    const specifier = textOf(node);
    if (specifier === undefined) unknown = true;
    else links.push({ target: resolve(file, specifier), runtime });
  };
  const isMeta = (node: ts.Node): boolean => ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) add(node.moduleSpecifier, isRuntimeImport(node));
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier) add(node.moduleSpecifier, isRuntimeExport(node));
    else if (ts.isImportTypeNode(node)) add(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, false);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0], true);
    else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && isMeta(node.expression.expression) && node.expression.name.text.startsWith("glob")) {
      const [patterns] = node.arguments;
      for (const pattern of patterns && ts.isArrayLiteralExpression(patterns) ? patterns.elements : [patterns]) {
        // A pattern that starts with "!" removes files.
        if (!textOf(pattern)?.startsWith("!")) add(pattern, true);
      }
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "URL") {
      const [path, base] = node.arguments ?? [];
      if (base && ts.isPropertyAccessExpression(base) && isMeta(base.expression)) add(path, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return { links, unknown };
}

// A job file has no JSX, no CSS, no react-dom, and no import from src/ui, also not of a type. TypeScript refuses JSX in a
// .ts file, so the name of the file is a sufficient check.
export function jobViolations(file: string, source: string): string[] {
  const { links, unknown } = linksOf(file, source);
  const found = links.map(({ target }) => target).filter((target) => reaches(target, "src/ui") || target.endsWith(".css") || isIn(target, "react-dom"));
  return [...(file.endsWith(".tsx") ? [`${file}: a job file has no JSX`] : []), ...found.map((target) => `${file}: ${target}`), ...(unknown ? [`${file}: ${NOT_LITERAL}`] : [])];
}

// The client is below the jobs and the views. So a client file imports neither, also not a type. If it did, a job file could
// reach a view through the client.
export function clientViolations(file: string, source: string): string[] {
  const { links, unknown } = linksOf(file, source);
  const found = links.map(({ target }) => target).filter((target) => reaches(target, "src/ui") || reaches(target, "src/jobs"));
  return [...found.map((target) => `${file}: ${target}`), ...(unknown ? [`${file}: ${NOT_LITERAL}`] : [])];
}

// The first chain of runtime imports from a file to src/client, through the .ts files of src/ui. A chain also ends at an
// import with a name that the check cannot read.
function chainToClient(target: string, files: Readonly<Record<string, string>>, seen: Set<string>): string[] | undefined {
  if (reaches(target, "src/client")) return [target];
  const file = [target, `${target}.ts`, `${target}/index.ts`].find((path) => path.endsWith(".ts") && isIn(path, "src/ui") && Object.hasOwn(files, path));
  if (file === undefined || seen.has(file)) return undefined;
  seen.add(file);
  const { links, unknown } = linksOf(file, files[file]!);
  if (unknown) return [file, NOT_LITERAL];
  for (const link of links.filter(({ runtime }) => runtime)) {
    const chain = chainToClient(link.target, files, seen);
    if (chain) return [file, ...chain];
  }
  return undefined;
}

// A view of a split panel takes no runtime value from src/client, also not through a hook of src/ui. A type is fine. The
// check stops at src/jobs, because a view may use a job. It stops at another view, because that view has its own check or its
// own entry. Each import of the view gives one chain at most. `files` maps each file of src/ui to its text.
export function viewViolations(view: string, files: Readonly<Record<string, string>>): string[] {
  const { links, unknown } = linksOf(view, files[view]!);
  const chains = links.filter(({ runtime }) => runtime).flatMap(({ target }) => [chainToClient(target, files, new Set())].filter((chain) => chain !== undefined));
  return [...chains, ...(unknown ? [[NOT_LITERAL]] : [])].map((chain) => [view, ...chain].join(" > "));
}

// The local name and the module of each runtime import, and of each name that a file gives on from another module.
type Name = { local: string; from: string; name: string };

function namesOf(file: string, source: string): { imports: Name[]; exports: Name[]; stars: string[] } {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imports: Name[] = [];
  const exports: Name[] = [];
  const stars: string[] = [];
  for (const node of tree.statements) {
    if (ts.isImportDeclaration(node) && isRuntimeImport(node)) {
      const from = resolve(file, textOf(node.moduleSpecifier)!);
      const { name, namedBindings } = node.importClause ?? {};
      if (name) imports.push({ local: name.text, from, name: "default" });
      if (namedBindings && ts.isNamespaceImport(namedBindings)) imports.push({ local: namedBindings.name.text, from, name: "*" });
      else if (namedBindings) imports.push(...namedBindings.elements.filter(({ isTypeOnly }) => !isTypeOnly).map((item) => ({ local: item.name.text, from, name: (item.propertyName ?? item.name).text })));
    }
  }
  const imported = (local: string) => imports.filter((item) => item.local === local);
  for (const node of tree.statements) {
    if (ts.isExportDeclaration(node) && isRuntimeExport(node)) {
      const from = node.moduleSpecifier && resolve(file, textOf(node.moduleSpecifier)!);
      if (from !== undefined && !(node.exportClause && ts.isNamedExports(node.exportClause))) stars.push(from);
      else if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements.filter(({ isTypeOnly }) => !isTypeOnly)) {
          const name = (item.propertyName ?? item.name).text;
          exports.push(...(from === undefined ? imported(name) : [{ local: name, from, name }]).map((found) => ({ ...found, local: item.name.text })));
        }
      }
    } else if (ts.isVariableStatement(node) && node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) {
      // "export const make = createApiClient" gives the import on too.
      for (const { name, initializer } of node.declarationList.declarations) {
        if (ts.isIdentifier(name) && initializer && ts.isIdentifier(initializer)) exports.push(...imported(initializer.text).map((found) => ({ ...found, local: name.text })));
      }
    }
  }
  return { imports, exports, stars };
}

// The chain by which a name of a module comes from src/client, through the .ts and the .tsx files of src/ui that give it on.
function nameFromClient(from: string, name: string, files: Readonly<Record<string, string>>, seen: ReadonlySet<string> = new Set()): string[] | undefined {
  if (reaches(from, "src/client")) return [from];
  const file = [from, `${from}.tsx`, `${from}.ts`].find((path) => isIn(path, "src/ui") && Object.hasOwn(files, path));
  if (file === undefined || seen.has(`${file} ${name}`)) return undefined;
  const next = new Set([...seen, `${file} ${name}`]);
  const { exports, stars } = namesOf(file, files[file]!);
  const links = [...exports.filter(({ local }) => name === "*" || local === name).map((item) => [item.from, item.name] as const), ...stars.map((star) => [star, name] as const)];
  for (const [target, wanted] of links) {
    const chain = nameFromClient(target, wanted, files, next);
    if (chain) return [file, ...chain];
  }
  return undefined;
}

const SENDERS: ReadonlySet<string> = new Set(["fetch", "sendBeacon", "XMLHttpRequest", "WebSocket", "EventSource"]);

// The view that connects the jobs sends no request. It can give the fetch of its props to a hook or to a view, and it can do
// nothing else with it. The name of each .tsx export that is not a component or a constant needs an entry in allowed, because
// viewViolations does not look in a .tsx file.
export function frameViolations(view: string, files: Readonly<Record<string, string>>, allowed: readonly string[]): string[] {
  const source = files[view]!;
  const found: string[] = [];
  const tree = ts.createSourceFile(view, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const isGivenOn = ({ parent }: ts.Node): boolean =>
    ts.isShorthandPropertyAssignment(parent) || ts.isBindingElement(parent) || ts.isPropertySignature(parent) || ts.isJsxAttribute(parent) || (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent));
  const visit = (node: ts.Node): void => {
    const name = ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : undefined;
    if (name !== undefined && SENDERS.has(name) && !(name === "fetch" && isGivenOn(node))) found.push(`${view}: uses ${name}`);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  for (const { from, name } of namesOf(view, source).imports) {
    const chain = nameFromClient(from, name, files);
    if (chain) found.push([view, ...chain].join(" > "));
    else if (Object.hasOwn(files, `${from}.tsx`) && !/^[A-Z]/.test(name) && !allowed.includes(name)) found.push(`${view}: ${name} of ${from}.tsx`);
  }
  return found;
}

// Checks each view that is on no list. So a file becomes checked when a split removes its panel from the list, and a new
// view is checked from its first day.
export function splitViolations(files: Readonly<Record<string, string>>, ...lists: readonly PanelList[]): string[] {
  const listed = new Set(lists.flatMap((list) => Object.values(list).flat()));
  return Object.keys(files).flatMap((file) => (!file.endsWith(".tsx") || listed.has(file) ? [] : viewViolations(file, files)));
}

// Each entry names files that exist, and a file is in one entry only. A file in two entries stays unchecked after the split
// of the first panel.
export function listProblems(existing: readonly string[], ...lists: readonly PanelList[]): string[] {
  const files = new Set(existing);
  const seen = new Map<string, string>();
  const found: string[] = [];
  for (const [panel, views] of lists.flatMap((list) => Object.entries(list))) {
    if (views.length === 0) found.push(`${panel}: no view file`);
    for (const file of views) {
      if (!files.has(file)) found.push(`${panel}: ${file} does not exist`);
      const other = seen.get(file);
      if (other !== undefined) found.push(`${panel}: ${file} is also in ${other}`);
      seen.set(file, panel);
    }
  }
  return found;
}
