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

// A view of a split panel takes no runtime value from src/client. A type is fine.
export function viewViolations(file: string, source: string): string[] {
  const { links, unknown } = linksOf(file, source);
  const found = links.filter(({ target, runtime }) => runtime && reaches(target, "src/client"));
  return [...found.map(({ target }) => `${file}: ${target}`), ...(unknown ? [`${file}: ${NOT_LITERAL}`] : [])];
}

// Checks each view that is on no list. So a file becomes checked when a split removes its panel from the list, and a new
// view is checked from its first day.
export function splitViolations(views: Readonly<Record<string, string>>, ...lists: readonly PanelList[]): string[] {
  const listed = new Set(lists.flatMap((list) => Object.values(list).flat()));
  return Object.entries(views).flatMap(([file, source]) => (listed.has(file) ? [] : viewViolations(file, source)));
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
