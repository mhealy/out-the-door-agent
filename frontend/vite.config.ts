import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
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
    // Discover lazy email readers before a developer opens a file. A
    // dependency rebundle in the middle of a review would clear its tab.
    optimizeDeps: { include: ["postal-mime", "htmlparser2"] },
    // This package exports its JS entry only. Serve the two WASM assets
    // locally for the scan worker, independent of the deployment origin.
    resolve: { alias: {
      "@ocr-core": fileURLToPath(new URL("./node_modules/tesseract-wasm/dist", import.meta.url)),
    } },
    build: {
      license: { fileName: "third-party-licenses.md" },
      // Cache React and the router. Let the bundler follow query imports
      // so the agent and inbox observers load with their screens. Keep
      // read-only evidence and backup access in the initial garage.
      // The standalone edition uses its own single-file build.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: "framework", test: /[\\/]node_modules[\\/](?:react(?:-dom)?|scheduler|react-router)[\\/]/ },
              // Keep the query provider with the initial garage so the two
              // can share compression without pulling in inbox-only checks.
              { name: "garage", test: /[\\/]src[\\/](?:main|App)\.tsx$/ },
            ],
          },
        },
      },
    },
    server: { proxy, strictPort: true },
    preview: { proxy },
    test: {
      environment: "jsdom",
      setupFiles: "./src/test/setup.ts",
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
