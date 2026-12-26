import { log } from './context'

export interface Email { to: string; subject: string; heading: string; text: string; action?: { label: string; url: string }; footer?: string }

const escape = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

/** Development only: emails are kept here and shown at /api/dev/outbox instead of being sent. */
export const outbox: (Email & { at: number })[] = []

export const emailConfigured = (env: Env) => env.ENVIRONMENT === 'development' || !!(env.RESEND_API_KEY && env.EMAIL_FROM)

function html(m: Email) {
  const button = m.action
    ? `<p style="margin:28px 0"><a href="${escape(m.action.url)}" style="background:#17243A;color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600;display:inline-block">${escape(m.action.label)}</a></p><p style="color:#5F6B7D;font-size:13px;word-break:break-all">Or open this address: ${escape(m.action.url)}</p>`
    : ''
  return `<!doctype html><html lang="en"><body style="margin:0;background:#F7F8FA;font-family:Inter,-apple-system,'Segoe UI',sans-serif;color:#17243A"><div style="max-width:480px;margin:0 auto;padding:40px 20px"><p style="font-weight:700;letter-spacing:.14em;margin:0 0 20px">KINORA</p><div style="background:#fff;border:1px solid #E8EBF0;border-radius:16px;padding:32px"><h1 style="font-size:21px;margin:0 0 12px">${escape(m.heading)}</h1><p style="font-size:15px;line-height:1.6;margin:0;white-space:pre-line">${escape(m.text)}</p>${button}</div>${m.footer ? `<p style="color:#5F6B7D;font-size:13px;line-height:1.5;margin:20px 4px">${escape(m.footer)}</p>` : ''}</div></body></html>`
}

/** Returns whether the message was accepted for delivery. */
export async function sendEmail(env: Env, m: Email): Promise<boolean> {
  if (!env.RESEND_API_KEY && env.ENVIRONMENT === 'development') {
    outbox.unshift({ ...m, at: Date.now() })
    outbox.length = Math.min(outbox.length, 50)
    return true
  }
  if (!emailConfigured(env)) {
    log('error', 'email is not configured')
    return false
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_FROM, to: [m.to], subject: m.subject, html: html(m),
        text: [m.heading, m.text, m.action && `${m.action.label}: ${m.action.url}`, m.footer].filter(Boolean).join('\n\n'),
      }),
    })
    if (!res.ok) log('error', 'email rejected', { status: res.status, reason: (await res.text()).slice(0, 300) })
    else await res.body?.cancel()
    return res.ok
  } catch (e) {
    log('error', 'email failed', { error: String(e) })
    return false
  }
}
