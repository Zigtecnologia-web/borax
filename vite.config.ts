export default {
  test: { setupFiles: ["src/testSetup.ts"] },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
};
