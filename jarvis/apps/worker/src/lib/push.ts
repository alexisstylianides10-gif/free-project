import { decrypt, encrypt, fromBase64, toBase64Url } from "./crypto";

/** Web Push without a library: RFC 8291 (message encryption) and RFC 8292 (server identification, "VAPID"). */
const enc = new TextEncoder();
const EC = { name: "ECDH", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", namedCurve: "P-256" } as const;
/** Only the browsers' own push services: the address comes from the client, so anything else is refused. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^web\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[\w-]+\.notify\.windows\.com$/];

export interface Subscription { endpoint: string; p256dh: string; auth: string }
export interface PushMessage { title: string; body: string; path: string }

export function isPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname, port, username } = new URL(value);
  return protocol === "https:" && !port && !username && SERVICES.some((s) => s.test(hostname));
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hkdf(secret: BufferSource, salt: BufferSource, info: BufferSource, bytes: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** Only the subscribed browser can read the result; the push service that relays it cannot. */
export async function encryptPush(message: string, sub: Pick<Subscription, "p256dh" | "auth">): Promise<Uint8Array> {
  const theirs = fromBase64(sub.p256dh);
  const pair = await crypto.subtle.generateKey(EC, true, ["deriveBits"]) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  const peer = await crypto.subtle.importKey("raw", theirs, EC, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: peer } as unknown as SubtleCryptoDeriveKeyAlgorithm, pair.privateKey, 256);
  const secret = await hkdf(shared, fromBase64(sub.auth), concat(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await hkdf(secret, salt, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const nonce = await hkdf(secret, salt, enc.encode("Content-Encoding: nonce\0"), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(message), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

interface ServerKey { publicKey: string; privateKey: JsonWebKey }
/** The key that identifies this server to push services. Made on first use, so there is nothing to set up. */
async function serverKey(env: Env): Promise<ServerKey> {
  const load = async () => {
    const value = await env.DB.prepare("SELECT value FROM server_keys WHERE name = 'push'").first<string>("value");
    return value ? JSON.parse(await decrypt(value, env.CREDENTIALS_KEY, "push")) as ServerKey : null;
  };
  const saved = await load();
  if (saved) return saved;
  const pair = await crypto.subtle.generateKey(SIGN, true, ["sign", "verify"]) as CryptoKeyPair;
  const made: ServerKey = {
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer)),
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey,
  };
  await env.DB.prepare("INSERT INTO server_keys (name, value) VALUES ('push', ?) ON CONFLICT DO NOTHING").bind(await encrypt(JSON.stringify(made), env.CREDENTIALS_KEY, "push")).run();
  return (await load())!; // another request may have won the race
}
export const pushPublicKey = async (env: Env) => (await serverKey(env)).publicKey;

async function send(env: Env, sub: Subscription, message: PushMessage): Promise<Response> {
  const { publicKey, privateKey } = await serverKey(env);
  const json = (v: unknown) => toBase64Url(enc.encode(JSON.stringify(v)));
  const claims = `${json({ typ: "JWT", alg: "ES256" })}.${json({ aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://github.com/alexisstylianides10-gif/free-project" })}`;
  const key = await crypto.subtle.importKey("jwk", privateKey, SIGN, false, ["sign"]);
  const signature = toBase64Url(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(claims))));
  return fetch(sub.endpoint, {
    method: "POST", redirect: "manual",
    headers: { Authorization: `vapid t=${claims}.${signature}, k=${publicKey}`, "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "43200", Urgency: "high" },
    body: await encryptPush(JSON.stringify(message), sub),
  });
}

/** Sends to every device that asked for alerts. Returns how many push services accepted it. */
export async function push(env: Env, userId: string, { title, body, path }: PushMessage): Promise<number> {
  const { results } = await env.DB.prepare("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?").bind(userId).all<Subscription>();
  const sent = await Promise.all(results.map(async (sub) => {
    try {
      const res = await send(env, sub, { title, body: body.slice(0, 600), path });
      if (res.ok) return true;
      // 404 and 410 mean the browser has unsubscribed.
      if (res.status === 404 || res.status === 410) await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(sub.endpoint).run();
      else console.warn(JSON.stringify({ event: "push.refused", status: res.status, detail: (await res.text()).slice(0, 300) }));
    } catch (error) { console.warn(JSON.stringify({ event: "push.failed", error: String(error) })); }
    return false;
  }));
  return sent.filter(Boolean).length;
}
