export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Null if the text is not base64url. */
export function fromBase64Url(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export const randomToken = (bytes = 32) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

/** Enough for long random tokens, which cannot be guessed. Never use it for passwords. */
export async function digest(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** No I, L, O, U, 0 or 1, which are easy to misread on paper. */
const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
/** 20 letters, about 98 random bits. */
export function newRecoveryCode(): string {
  const letters: string[] = [];
  while (letters.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 240 && letters.length < 20) letters.push(LETTERS[b % 30]!);
  return letters.join("").match(/.{5}/g)!.join("-");
}
/** Forgives small letters, spaces and missing dashes. */
export const readRecoveryCode = (input: unknown) => (typeof input === "string" ? input.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40) : "");
