// Content scripts can't use ES imports: build as a single IIFE into dist/content.js.
import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist",
    emptyOutDir: false,
    lib: { entry: resolve(import.meta.dirname, "src/content/index.ts"), name: "agenthaloContent", formats: ["iife"], fileName: () => "content.js" },
  },
});
