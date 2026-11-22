import { defineConfig } from "vite";

// De webversie leest dezelfde data/building.json als het Godot-spel (één bron).
export default defineConfig({
  base: "./",
  server: { fs: { allow: [".."] }, host: true },
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
});
