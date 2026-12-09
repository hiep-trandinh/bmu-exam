import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { attachLocalApiMiddleware } from "./scripts/local-api-middleware.ts";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "ksnk-local-api",
      configureServer(server) {
        attachLocalApiMiddleware(server);
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(__dirname, "./src/shared"),
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
