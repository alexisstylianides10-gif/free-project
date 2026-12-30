import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(new URL("migrations", import.meta.url).pathname);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { MIGRATIONS: migrations, GOOGLE_CLIENT_ID: "our-app", GOOGLE_CLIENT_SECRET: "not-a-real-secret" } },
    }),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
