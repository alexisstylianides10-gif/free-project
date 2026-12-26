import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { PASSWORD_MAX, PASSWORD_MIN } from '@shared/constants'
import * as s from '../db/schema'
import type { Db } from './context'
import { sendEmail } from './email'
import { acceptPending } from './membership'

export const appUrl = (env: Env, requestUrl: string) => (env.APP_URL || new URL(requestUrl).origin).replace(/\/$/, '')

export function createAuth(env: Env, db: Db, requestUrl: string, waitUntil: (p: Promise<unknown>) => void) {
  const base = appUrl(env, requestUrl)
  const auth = betterAuth({
    appName: 'Kinora',
    baseURL: base,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [base],
    database: drizzleAdapter(db, { provider: 'sqlite', schema: { user: s.users, session: s.sessions, account: s.accounts, verification: s.verifications } }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        await sendEmail(env, {
          to: user.email, subject: 'Reset your Kinora password', heading: 'Choose a new password',
          text: 'Use the button below to set a new password. The link works for one hour.',
          action: { label: 'Reset password', url: `${base}/reset-password#token=${encodeURIComponent(token)}` },
          footer: 'If you did not ask for this, you can ignore this email. Your password has not changed.',
        })
      },
      onExistingUserSignUp: async ({ user }) => {
        if (!user.emailVerified) {
          await auth.api.sendVerificationEmail({ body: { email: user.email, callbackURL: '/verified' } })
          return
        }
        await sendEmail(env, {
          to: user.email, subject: 'You already have a Kinora account', heading: 'You already have an account',
          text: 'Someone, hopefully you, tried to register with this email address. Sign in with your existing password instead. If you were given an invitation code, you can enter it after signing in.',
          action: { label: 'Sign in', url: `${base}/sign-in` },
          footer: 'If this was not you, no action is needed.',
        })
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(env, {
          to: user.email, subject: 'Confirm your email for Kinora', heading: `Welcome, ${user.name}`,
          text: 'Confirm your email address to finish setting up your account. The link works for 24 hours.',
          action: { label: 'Confirm email', url },
          footer: 'If you did not create a Kinora account, you can ignore this email.',
        })
      },
      afterEmailVerification: async (user) => {
        await acceptPending(env, db, user)
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Kinora applies its own limits, stored in D1, before requests reach this library.
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix: 'kinora',
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      backgroundTasks: { handler: waitUntil },
    },
    telemetry: { enabled: false },
  })
  return auth
}
