import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  ...(mode === "frozen"
    ? {
        resolve: {
          alias: [
            {
              find: /^\.\/App$/,
              replacement: fileURLToPath(
                new URL("./frontend/src/frozen/App.tsx", import.meta.url),
              ),
            },
          ],
        },
        build: { outDir: "dist-frozen" },
      }
    : {}),
  base: process.env.VITE_BASE_PATH || "/",
  server: {
    port: 5173,
    fs: {
      deny: [
        "**/local_data/**",
        "**/RNA_v*_data/**",
        "**/*.sqlite",
        "**/.env*",
        "**/.git/**",
        "**/*.{crt,pem}",
      ],
    },
  },
}));
