import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = "http://localhost:8787";
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@shared": new URL("../worker/src/shared.ts", import.meta.url).pathname, "@spoken": new URL("../worker/src/spoken.ts", import.meta.url).pathname } },
  // Inlined assets become data: URLs, which the Content-Security-Policy blocks.
  build: { target: "es2023", assetsInlineLimit: 0 },
  server: {
    proxy: {
      "/api": { target: api, ws: true, changeOrigin: true, configure: (p) => {
        // The Worker only accepts same-origin requests, so present the dev server as that origin.
        p.on("proxyReq", (r) => { if (r.getHeader("origin")) r.setHeader("origin", api); });
        p.on("proxyReqWs", (r) => r.setHeader("origin", api));
      } },
    },
  },
});
