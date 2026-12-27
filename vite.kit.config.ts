// The page kit (ADR 091): one self-contained script, served to show_page pages as borax-page://localhost/kit.js.
// Built after the app into the same dist folder, so Tauri embeds it with the frontend.
export default {
  build: {
    outDir: "dist",
    emptyOutDir: false,
    copyPublicDir: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    lib: {
      entry: "src/pagekit/kit.ts",
      name: "BoraxPageKit",
      formats: ["iife"],
      fileName: () => "pagekit.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  define: { "process.env.NODE_ENV": '"production"' },
};
