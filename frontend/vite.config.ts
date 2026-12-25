import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "..", ["VITE_", "OTD_API_TARGET"]);
  const target = env.OTD_API_TARGET || env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
  const proxy = {
    "/api": {
      target: target.replace("://localhost:", "://127.0.0.1:"),
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api(?=\/|$)/, ""),
    },
  };
  return {
    envDir: "..",
    plugins: [react()],
    server: { proxy, strictPort: true },
    preview: { proxy },
    test: {
      environment: "jsdom",
      setupFiles: "./src/test/setup.ts",
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
