// Find imports in a src/domain file that reach client, worker, or ui.
// Return one message for each forbidden import. An empty list means the file is clean.

const FORBIDDEN = ["src/client", "src/worker", "src/ui"];

export function importSpecifiers(source: string): string[] {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

export function resolveFromDomain(file: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  const parts = ["src", "domain", ...file.split("/").slice(1, -1)];
  for (const part of specifier.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function isForbidden(path: string): boolean {
  return FORBIDDEN.some((dir) => path === dir || path.startsWith(`${dir}/`));
}

export function violations(file: string, source: string): string[] {
  return importSpecifiers(source)
    .filter((specifier) => isForbidden(resolveFromDomain(file, specifier)))
    .map((specifier) => `${file}: ${specifier}`);
}
