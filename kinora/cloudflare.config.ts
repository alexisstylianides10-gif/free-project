import { bindings, defineConfig, exports, triggers } from 'cf/config'
import settings from './deployment.json' with { type: 'json' }
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' }

/** Everything specific to one deployment lives in deployment.json. Secrets are never stored in either file. */
export default defineConfig(({ mode }) => ({
  worker: {
    name: 'kinora-family',
    // Only reachable at its own domain, which is attached in the Cloudflare dashboard.
    workersDev: false,
    previewUrls: false,
    entrypoint,
    compatibilityDate: '2026-12-16',
    compatibilityFlags: ['nodejs_compat'],
    assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/api/*'] },
    // Reminders, daily notices and clean-up.
    triggers: [triggers.scheduled({ schedule: '*/5 * * * *' })],
    observability: { enabled: true, logs: { enabled: true, headSamplingRate: 1 }, traces: { enabled: true, headSamplingRate: 0.05 } },
    env: {
      // Only `npm run dev` uses development mode. Builds are always production.
      ENVIRONMENT: bindings.text<string>(mode === 'development' ? 'development' : 'production'),
      APP_URL: bindings.text<string>(mode === 'development' ? 'http://localhost:5173' : settings.appUrl),
      EMAIL_FROM: bindings.text<string>(settings.emailFrom),
      VAPID_PUBLIC_KEY: bindings.text<string>(settings.vapidPublicKey),
      VAPID_SUBJECT: bindings.text<string>(settings.vapidSubject),
      // Optional assistant. Stays off unless this names a Workers AI model and an "AI" binding exists.
      ASSISTANT_MODEL: bindings.text<string>(settings.assistantModel),
      BETTER_AUTH_SECRET: bindings.secret(),
      // Typed as optional in worker/env.d.ts. In development, emails go to /api/dev/outbox instead.
      ...((mode === 'production' ? { RESEND_API_KEY: bindings.secret() } : {}) as object),
      ...((settings.vapidPublicKey ? { VAPID_PRIVATE_KEY: bindings.secret() } : {}) as object),
      DB: bindings.d1({ name: 'kinora-family', id: settings.databaseId }),
      // Private bucket. Never enable public access on it: files are only served through /api/media.
      MEDIA: bindings.r2({ name: 'kinora-family-media', jurisdiction: 'eu' }),
    },
    exports: { FamilyHub: exports.durableObject({ storage: 'sqlite' }) },
  },
}))
