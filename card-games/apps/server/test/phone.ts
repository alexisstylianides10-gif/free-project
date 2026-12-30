import { SELF } from "cloudflare:test";
import { fromBase64Url, toBase64Url } from "../src/crypto.ts";

export const ORIGIN = "https://x";
const FACE = { style: "cap", skin: "#d9a273", hair: "#2b2320", colour: "#c8202f", beard: "moustache", glasses: "none" };
export const face = FACE;

interface Held {
  id: string;
  pair: CryptoKeyPair;
}
export interface Twist {
  origin?: string;
  host?: string;
  flags?: number;
  type?: string;
  challenge?: string;
}

const sha = async (data: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const text = (t: string) => new TextEncoder().encode(t);
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));
/** As devices write it: without leading zeros, and with one if the number would look negative. */
const derNumber = (n: Uint8Array) => {
  const from = n.findIndex((b) => b !== 0);
  const bare = n.subarray(from === -1 ? 31 : from);
  const body = bare[0]! > 127 ? [0, ...bare] : [...bare];
  return [2, body.length, ...body];
};

/** A browser with cookies and a phone's passkeys, as a player has them. */
export class Visitor {
  cookies = new Map<string, string>();
  held: Held[] = [];

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const r = await SELF.fetch(`${ORIGIN}/api${path}`, {
      method,
      redirect: "manual",
      headers: { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "), ...(method === "POST" && { origin: ORIGIN }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const line of r.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (/Max-Age=0/.test(line)) this.cookies.delete(name!);
      else this.cookies.set(name!, value!);
    }
    const raw = await r.text();
    return { status: r.status, text: raw, headers: r.headers, ...(raw ? JSON.parse(raw) : {}) } as any;
  }

  async #data(host: string, flags: number, rest = new Uint8Array()) {
    return join(await sha(text(host)), Uint8Array.of(flags, 0, 0, 0, 0), rest);
  }

  async create(challenge: string, twist: Twist = {}) {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const id = crypto.getRandomValues(new Uint8Array(16));
    this.held.push({ id: toBase64Url(id), pair });
    return {
      id: toBase64Url(id),
      key: toBase64Url((await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer),
      alg: -7,
      clientData: toBase64Url(text(JSON.stringify({ type: twist.type ?? "webauthn.create", challenge: twist.challenge ?? challenge, origin: twist.origin ?? ORIGIN }))),
      authenticator: toBase64Url(await this.#data(twist.host ?? "x", twist.flags ?? 0x45, join(new Uint8Array(16), Uint8Array.of(0, 16), id))),
    };
  }

  async sign(challenge: string, { id, pair }: Held, twist: Twist = {}) {
    const clientData = text(JSON.stringify({ type: twist.type ?? "webauthn.get", challenge: twist.challenge ?? challenge, origin: twist.origin ?? ORIGIN }));
    const authenticator = await this.#data(twist.host ?? "x", twist.flags ?? 0x05);
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, join(authenticator, await sha(clientData))));
    const body = [...derNumber(raw.subarray(0, 32)), ...derNumber(raw.subarray(32))];
    return { id, clientData: toBase64Url(clientData), authenticator: toBase64Url(authenticator), signature: toBase64Url(Uint8Array.of(0x30, body.length, ...body)) };
  }

  challenge = async (username?: string) => this.call("POST", "/account/challenge", username === undefined ? {} : { username });

  async signUp(username: string, extra: Record<string, unknown> = {}, twist?: Twist) {
    const { challenge } = await this.challenge();
    return this.call("POST", "/account/signup", { username, name: username, face: FACE, language: "el", adult: true, passkey: await this.create(challenge, twist), ...extra });
  }
  async signIn(twist?: Twist, held = this.held[0]!) {
    const { challenge } = await this.challenge();
    return this.call("POST", "/account/signin", { passkey: await this.sign(challenge, held, twist) });
  }
}

let count = 0;
/** A new player with an account. */
export async function member(name = `player${++count}`) {
  const visitor = new Visitor();
  const { status, code } = await visitor.signUp(name);
  if (status !== 201) throw new Error(`sign-up failed: ${status}`);
  return Object.assign(visitor, { username: name, code: code as string });
}
export { fromBase64Url };
