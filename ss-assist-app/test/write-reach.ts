import ts from "typescript";

// Find the paths by which a chat tool can reach a write (slice 13 Task 8). The walk starts at every declaration of a
// root file. It follows each name to its declaration, through imports and re-exports, and reads only the declarations
// that it reaches. So a read function and a write function can be in one client file.
//
// A find is one of these in reached code:
// - a use of post, put, patch, or delete as a member. Each write function of src/client uses one of them.
// - a use of fetch or of another way to send a request.
// - an import that the walk cannot follow.
// A member counts when code reads it with a dot, in brackets with a literal, or in a destructuring. The walk does not
// report a member whose name is not a literal.
// The check also finds the delete method of a Map or a Set. Use another way to write that code.
// The walk does not read types. It does not know what an injected port does, so the test also starts at the file that
// makes the port.

const WRITE_MEMBERS: ReadonlySet<string> = new Set(["post", "put", "patch", "delete"]);
const SENDERS: ReadonlySet<string> = new Set(["fetch", "sendBeacon", "XMLHttpRequest", "WebSocket", "EventSource"]);

type Link = { specifier: string; name: string };

type Module = {
  declared: Map<string, ts.Node[]>;
  imported: Map<string, Link>;
  exported: Map<string, { local: string } | Link>;
  // The specifiers of "export * from".
  stars: string[];
  // The specifiers of imports with no names.
  bare: string[];
  // The statements that run when the module loads and that declare nothing.
  effects: ts.Node[];
};

function textOf(node: ts.Node | undefined): string | undefined {
  return node !== undefined && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundNames(element.name) : []));
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);
}

function readModule(file: string, source: string): Module {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const module: Module = { declared: new Map(), imported: new Map(), exported: new Map(), stars: [], bare: [], effects: [] };
  const declare = (name: string, node: ts.Node, statement: ts.Node): void => {
    module.declared.set(name, [...(module.declared.get(name) ?? []), node]);
    if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      module.exported.set(hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? "default" : name, { local: name });
    }
  };

  for (const statement of tree.statements) {
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue;
    if (ts.isImportDeclaration(statement)) {
      const specifier = textOf(statement.moduleSpecifier) ?? "";
      const clause = statement.importClause;
      if (clause === undefined) module.bare.push(specifier);
      if (clause === undefined || clause.isTypeOnly) continue;
      if (clause.name) module.imported.set(clause.name.text, { specifier, name: "default" });
      const bindings = clause.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) module.imported.set(bindings.name.text, { specifier, name: "*" });
      if (bindings && ts.isNamedImports(bindings)) {
        for (const item of bindings.elements) {
          if (!item.isTypeOnly) module.imported.set(item.name.text, { specifier, name: (item.propertyName ?? item.name).text });
        }
      }
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const specifier = textOf(statement.moduleSpecifier);
      const clause = statement.exportClause;
      if (clause === undefined) module.stars.push(specifier ?? "");
      else if (ts.isNamespaceExport(clause)) module.exported.set(clause.name.text, { specifier: specifier ?? "", name: "*" });
      else {
        for (const item of clause.elements) {
          if (item.isTypeOnly) continue;
          const name = (item.propertyName ?? item.name).text;
          module.exported.set(item.name.text, specifier === undefined ? { local: name } : { specifier, name });
        }
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of boundNames(declaration.name)) declare(name, declaration, statement);
      }
    } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) {
      declare(statement.name?.text ?? "default", statement, statement);
    } else if (ts.isExportAssignment(statement)) {
      declare("default", statement, statement);
      module.exported.set("default", { local: "default" });
    } else {
      module.effects.push(statement);
    }
  }
  return module;
}

// The text of a member name: a name, a text, or a computed name that is a literal, such as ["post"].
function memberText(name: ts.Node): string | undefined {
  if (ts.isIdentifier(name)) return name.text;
  return textOf(ts.isComputedPropertyName(name) ? name.expression : name);
}

// True when an assignment writes to this expression, as in ({ post: send } = api). Then an object literal is a pattern
// that reads members. It does not make an object.
function isAssigned(node: ts.Node): boolean {
  const parent = node.parent;
  if (ts.isBinaryExpression(parent)) return parent.left === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
  if (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) return parent.initializer === node;
  if (ts.isPropertyAssignment(parent)) return parent.initializer === node && isAssigned(parent.parent);
  if (ts.isSpreadAssignment(parent)) return isAssigned(parent.parent);
  return (ts.isParenthesizedExpression(parent) || ts.isArrayLiteralExpression(parent) || ts.isSpreadElement(parent)) && isAssigned(parent);
}

// True when the identifier only names a member or a key, so it is not a use of a name of the module.
function isMemberName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return (ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node;
}

// files: the source text of each file, by its path from src, such as "client/schemes.ts". roots: the files where the
// walk starts. The result has one text for each find, with the path that leads to it. An empty list means no write.
export function writeReach(files: Readonly<Record<string, string>>, roots: readonly string[]): string[] {
  const modules = new Map<string, Module>();
  const seen = new Set<string>();
  const found: string[] = [];

  const moduleOf = (file: string): Module => {
    const known = modules.get(file);
    if (known) return known;
    const module = readModule(file, files[file]);
    modules.set(file, module);
    return module;
  };

  // True the first time only, so each part is read once and a cycle ends.
  const isNew = (key: string): boolean => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };

  // The file of a specifier, null for a package, or undefined when no file matches.
  const resolve = (from: string, specifier: string): string | null | undefined => {
    if (!specifier.startsWith(".") && !specifier.startsWith("/")) return null;
    const parts = specifier.startsWith("/") ? [] : from.split("/").slice(0, -1);
    for (const part of specifier.replace(/^\/src\//, "/").split("/")) {
      if (part === "..") parts.pop();
      else if (part !== "." && part !== "") parts.push(part);
    }
    const path = parts.join("/");
    // A JSON file holds data only.
    if (path.endsWith(".json")) return null;
    return [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find((candidate) => Object.hasOwn(files, candidate));
  };

  const follow = (file: string, link: Link, trail: readonly string[]): void => {
    const target = resolve(file, link.specifier);
    if (target === null) return;
    if (target === undefined) found.push([...trail, `${file}: cannot find ${link.specifier}`].join(" > "));
    else visitExport(target, link.name, trail);
  };

  const enter = (file: string, trail: readonly string[]): void => {
    if (!isNew(file)) return;
    const module = moduleOf(file);
    for (const node of module.effects) scan(file, node, [...trail, file]);
    for (const specifier of module.bare) follow(file, { specifier, name: "*" }, [...trail, file]);
  };

  const visitExport = (file: string, name: string, trail: readonly string[]): void => {
    enter(file, trail);
    if (!isNew(`${file}#export ${name}`)) return;
    const module = moduleOf(file);
    if (name === "*") {
      for (const exported of module.exported.keys()) visitExport(file, exported, trail);
      for (const specifier of module.stars) follow(file, { specifier, name: "*" }, trail);
      return;
    }
    const target = module.exported.get(name);
    // With no such export here, one of the "export *" files can have the name. Without one, the name is a type.
    if (target === undefined) for (const specifier of module.stars) follow(file, { specifier, name }, trail);
    else if ("local" in target) visitName(file, target.local, trail);
    else follow(file, target, trail);
  };

  const visitName = (file: string, name: string, trail: readonly string[]): void => {
    const module = moduleOf(file);
    const nodes = module.declared.get(name);
    const link = module.imported.get(name);
    if ((nodes === undefined && link === undefined) || !isNew(`${file}#${name}`)) return;
    if (nodes) for (const node of nodes) scan(file, node, [...trail, `${file} ${name}`]);
    else if (link) follow(file, link, trail);
  };

  const scan = (file: string, root: ts.Node, trail: readonly string[]): void => {
    const report = (what: string): void => {
      found.push([...trail, what].join(" > "));
    };
    const member = (name: string | undefined): void => {
      if (name !== undefined && (WRITE_MEMBERS.has(name) || SENDERS.has(name))) report(name);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isExpressionWithTypeArguments(node)) return visit(node.expression);
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
      if (ts.isPropertyAccessExpression(node)) member(node.name.text);
      else if (ts.isElementAccessExpression(node)) member(textOf(node.argumentExpression));
      else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        member(memberText(node.propertyName ?? node.name));
      } else if (ts.isObjectLiteralExpression(node) && isAssigned(node)) {
        for (const property of node.properties) if (property.name) member(memberText(property.name));
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const specifier = textOf(node.arguments[0]);
        if (specifier === undefined) report("import() with a name that is not a literal");
        else follow(file, { specifier, name: "*" }, trail);
      } else if (ts.isMetaProperty(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name.text.startsWith("glob")) {
        report("import.meta.glob");
      } else if (ts.isIdentifier(node) && !isMemberName(node)) {
        const module = moduleOf(file);
        if (SENDERS.has(node.text) && !module.declared.has(node.text) && !module.imported.has(node.text)) report(node.text);
        visitName(file, node.text, trail);
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
  };

  for (const file of roots) {
    if (!Object.hasOwn(files, file)) {
      found.push(`cannot find ${file}`);
      continue;
    }
    const module = moduleOf(file);
    for (const name of [...module.declared.keys(), ...module.imported.keys()]) visitName(file, name, []);
    visitExport(file, "*", []);
  }
  return found;
}
