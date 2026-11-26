import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}", "eval/**/*.test.ts", "scripts/**/*.test.mjs"],
    environment: "node",
    // Vitest gives an empty string for a CSS file, also with ?raw, unless it processes the file.
    // QuestionSetTree.test.tsx reads parts.css as text to check the shrink order of a tree line.
    css: { include: [/parts\.css/] },
  },
});
