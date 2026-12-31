import { decrypt, encrypt } from "../lib/crypto";

/** The key saved in Settings, or else the server's own secret. */
export async function claudeKey(env: Env): Promise<string | undefined> {
  const saved = await env.DB.prepare("SELECT value FROM server_keys WHERE name = 'claude'").first<string>("value");
  return saved ? decrypt(saved, env.CREDENTIALS_KEY, "claude") : env.ANTHROPIC_API_KEY || undefined;
}
export const saveClaudeKey = async (env: Env, key: string) => env.DB.prepare("INSERT OR REPLACE INTO server_keys (name, value) VALUES ('claude', ?)").bind(await encrypt(key, env.CREDENTIALS_KEY, "claude")).run();
export const forgetClaudeKey = (env: Env) => env.DB.prepare("DELETE FROM server_keys WHERE name = 'claude'").run();
