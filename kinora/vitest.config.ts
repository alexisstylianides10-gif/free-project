import { fileURLToPath } from 'node:url'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

const dir = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig(async () => ({
  resolve: { alias: { '@shared': dir('./shared') } },
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        bindings: {
          ENVIRONMENT: 'development',
          APP_URL: 'http://kinora.test',
          BETTER_AUTH_SECRET: 'test-only-secret-that-is-long-enough-0123456789',
          RESEND_API_KEY: '',
          TEST_MIGRATIONS: await readD1Migrations(dir('./worker/db/migrations')),
        },
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['./tests/setup.ts'], testTimeout: 30_000 },
}))
