import { fromBase64Url } from "./crypto.ts";

/**
 * Passkeys (WebAuthn), as small as they can safely be. We ask for no
 * attestation, so a new passkey proves nothing about the device: the account
 * simply belongs to whoever holds the private key.
 */

const ES256 = -7;
const RS256 = -257;
export const ALGORITHMS = [ES256, RS256];

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_CREDENTIAL = 0x40;

export interface Passkey {
  id: string;
  key: string;
  alg: number;
}

const fields = (input: unknown) => (typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {});

/** The challenge the browser signed, if this came from our own page. The caller checks that we gave it out. */
export function challengeOf(input: unknown, type: "webauthn.create" | "webauthn.get", origin: string): string | null {
  const bytes = fromBase64Url(fields(input).clientData);
  if (!bytes) return null;
  try {
    const client = fields(JSON.parse(new TextDecoder().decode(bytes)));
    if (client.type !== type || client.origin !== origin || client.crossOrigin === true) return null;
    return typeof client.challenge === "string" ? client.challenge : null;
  } catch {
    return null;
  }
}

/** Checks that the device made this for our site, and asked its owner for a finger, face or code. */
async function isOurs(data: Uint8Array<ArrayBuffer>, host: string): Promise<boolean> {
  if (data.length < 37) return false;
  const site = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(host)));
  const wanted = USER_PRESENT | USER_VERIFIED;
  return site.every((b, i) => b === data[i]) && (data[32]! & wanted) === wanted;
}

const importKey = (key: Uint8Array<ArrayBuffer>, alg: number) =>
  crypto.subtle.importKey("spki", key, alg === ES256 ? { name: "ECDSA", namedCurve: "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);

/** A new passkey, or null if anything about it is wrong. */
export async function newPasskey(input: unknown, host: string): Promise<Passkey | null> {
  const { id, key, alg, authenticator } = fields(input);
  const [idBytes, keyBytes, data] = [fromBase64Url(id), fromBase64Url(key), fromBase64Url(authenticator)];
  if (!idBytes?.length || idBytes.length > 1023 || !keyBytes || !data || !ALGORITHMS.includes(alg as number)) return null;
  if (!(await isOurs(data, host)) || !(data[32]! & HAS_CREDENTIAL)) return null;
  // After 37 bytes: 16 for the model, 2 for the length of the id, then the id.
  const length = (data[53]! << 8) | data[54]!;
  if (length !== idBytes.length || !idBytes.every((b, i) => b === data[55 + i])) return null;
  try {
    await importKey(keyBytes, alg as number);
  } catch {
    return null;
  }
  return { id: id as string, key: key as string, alg: alg as number };
}

/** Devices write an ECDSA signature as two DER numbers. Web Crypto wants two of exactly 32 bytes. */
export function plainSignature(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const out = new Uint8Array(64);
  let at = 2;
  if (der[0] !== 0x30 || der[1] !== der.length - 2) return null;
  for (const end of [32, 64]) {
    const length = der[at + 1];
    if (der[at] !== 0x02 || !length) return null;
    let number = der.subarray(at + 2, at + 2 + length);
    if (number.length !== length) return null;
    at += 2 + length;
    while (number.length > 32 && number[0] === 0) number = number.subarray(1);
    if (number.length > 32) return null;
    out.set(number, end - number.length);
  }
  return at === der.length ? out : null;
}

/** Whether this sign-in was signed by the passkey. The caller has checked the challenge. */
export async function isSignedBy(input: unknown, passkey: Passkey, host: string): Promise<boolean> {
  const given = fields(input);
  const [client, data, signature] = [fromBase64Url(given.clientData), fromBase64Url(given.authenticator), fromBase64Url(given.signature)];
  if (!client || !data || !signature || !(await isOurs(data, host))) return false;
  const plain = passkey.alg === ES256 ? plainSignature(signature) : signature;
  if (!plain) return false;
  const signed = new Uint8Array(data.length + 32);
  signed.set(data);
  signed.set(new Uint8Array(await crypto.subtle.digest("SHA-256", client)), data.length);
  const key = await importKey(fromBase64Url(passkey.key)!, passkey.alg);
  return crypto.subtle.verify(passkey.alg === ES256 ? { name: "ECDSA", hash: "SHA-256" } : "RSASSA-PKCS1-v1_5", key, plain, signed);
}
