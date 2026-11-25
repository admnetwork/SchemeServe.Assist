import { describe, expect, it } from "vitest";

// Every file in src/domain, read as text. Keys are relative to this folder.
const files = import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

const FORBIDDEN = ["src/client", "src/worker", "src/ui"];

// Find the module specifiers of static imports, re-exports, and dynamic imports.
export function importSpecifiers(source: string): string[] {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

// Resolve a relative specifier from a file in src/domain to a path from the package root.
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

describe("domain imports", () => {
  it("finds the domain source files", () => {
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["./environments.ts", "./proposal.ts", "./validate-proposal.ts"]),
    );
  });

  it("detects a forbidden import", () => {
    const sample = 'import { x } from "../client/api";\nexport * from "../ui/App";\nconst m = import("../worker/index");';
    const found = importSpecifiers(sample).map((s) => resolveFromDomain("./a.ts", s));
    expect(found).toEqual(["src/client/api", "src/ui/App", "src/worker/index"]);
    expect(found.every(isForbidden)).toBe(true);
  });

  it("imports nothing from client, worker, or ui", () => {
    const bad: string[] = [];
    for (const [file, source] of Object.entries(files)) {
      for (const specifier of importSpecifiers(source)) {
        if (isForbidden(resolveFromDomain(file, specifier))) bad.push(`${file}: ${specifier}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
