// Secrets and bindings that Kinora also runs without. cloudflare.config.ts adds them when they are needed.
declare namespace Cloudflare {
  interface Env {
    RESEND_API_KEY?: string
    VAPID_PRIVATE_KEY?: string
    AI?: { run(model: string, input: unknown): Promise<unknown> }
  }
}
