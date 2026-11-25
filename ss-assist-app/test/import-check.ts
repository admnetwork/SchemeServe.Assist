// Find imports in a src/domain file that reach client, worker, or ui.
// Return one message for each forbidden import. An empty list means the file is clean.

const FORBIDDEN = ["src/client", "src/worker", "src/ui"];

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
