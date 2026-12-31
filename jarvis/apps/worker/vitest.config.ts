import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations")),
          SETUP_CODE: "test-setup", CREDENTIALS_KEY: btoa("k".repeat(32)), ANTHROPIC_API_KEY: "sk-test",
          GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret",
        },
      },
    })),
  ],
  test: { setupFiles: ["./test/setup.ts"] },
});
