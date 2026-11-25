import { defineConfig } from "vite";

export default defineConfig({
  base: "/apps/assist/",
  build: { outDir: "dist", emptyOutDir: true },
});
