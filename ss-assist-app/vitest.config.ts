import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The tools of this repo are outside the package. The copy in the Workers repo has no ../tools/, so the pattern finds nothing there.
    include: ["src/**/*.test.{ts,tsx}", "eval/**/*.test.ts", "e2e/**/*.test.ts", "scripts/**/*.test.mjs", "../tools/*.test.mjs"],
    environment: "node",
    // pdf.js does not load the native canvas package in a test. See the file for the reason.
    // getByRole reads two style values from a cache in a jsdom test. See the file for the rules and the check mode.
    // An empty table of it.each fails. See test/no-empty-tables.ts.
    setupFiles: ["test/no-native-canvas.ts", "test/fast-computed-style.ts", "test/no-empty-tables.ts"],
    // A test in which no assertion ran fails, such as a loop of assertions over an empty list.
    expect: { requireAssertions: true },
    // Vitest gives an empty string for a CSS file, also with ?raw, unless it processes the file.
    // QuestionSetTree.test.tsx reads parts.css as text to check the shrink order of a tree line.
    // narrow-row.test.tsx reads rules.css as text to check the wrap of a rule row at the narrow width.
    // rules-search.test.tsx reads tokens.css and rules-view.css as text to check the focus ring of each control.
    // layout.test.tsx reads layout.css as text to check the workspace height and the divider handle.
    // usage-entry.test.tsx reads usage.css as text to check the scroll area of a wide table and the colours.
    // export-match.test.tsx reads export.css as text to check the alignment of the numbers in each table.
    css: { include: [/parts\.css/, /rules\.css/, /tokens\.css/, /rules-view\.css/, /layout\.css/, /usage\.css/, /export\.css/] },
  },
});
