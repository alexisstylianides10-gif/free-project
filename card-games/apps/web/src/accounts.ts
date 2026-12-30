import type { Portrait } from "@cards/core";
import type { Shown } from "@cards/rating";

export interface PlayerCard {
  username: string;
  name: string;
  face: Portrait;
}
export interface Me extends PlayerCard {
  language: string;
  /** The month of joining, like 2027-01. */
  since: string;
  passkeys: { id: string; added: number }[];
  google: boolean;
  /** Whether there is a recovery code. */
  recovery: boolean;
}
export interface Stat {
  game: string;
  versus: "people" | "bots";
  played: number;
  won: number;
  streak: number;
  best: number;
}
/** Someone's rating in one game. */
export interface GameRating extends Shown {
  game: string;
  /** Ranked games. */
  played: number;
}
export type Relation = "me" | "friend" | "asked" | "asksYou" | "none";
export interface Profile extends PlayerCard {
  since: string;
  relation: Relation;
  stats: Stat[];
  ratings: GameRating[];
}
export interface Social {
  friends: PlayerCard[];
  asking: PlayerCard[];
  asked: PlayerCard[];
  invitations: (PlayerCard & { table: string; game: string })[];
}
export interface PastGame {
  id: string;
  game: string;
  at: number;
  level: "easy" | "medium" | "hard";
  seat: number;
  teams: number[];
  places: number[];
  scores: number[];
  /** The rating before and after, if it was a ranked game. */
  change?: [before: number, after: number];
  players: { kind: "account" | "guest" | "bot" | "deleted"; username?: string; name?: string }[];
}

export type Answer = { status: number; code?: string } & Record<string, unknown>;
type Send = (method: "GET" | "POST", path: string, body?: unknown) => Promise<Answer>;

/** The phone's or computer's passkeys. Both throw when the person changes their mind. */
export interface Keys {
  create(ask: { challenge: string; user: string; passkeys: string[] }, username: string, name: string): Promise<unknown>;
  get(challenge: string): Promise<{ id: string }>;
}

/** Why something did not work. The words are in account-words.ts. */
export class Failed extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/** Accounts, wherever they are kept. */
export class Accounts {
  constructor(private readonly send: Send, private readonly keys: Keys | null, readonly pretend = false) {}

  get hasPasskeys() {
    return this.keys !== null;
  }

  async #ask<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const answer = await this.send(method, path, body).catch(() => ({ status: 0, code: "offline" }) as Answer);
    if (answer.status >= 200 && answer.status < 300) return answer as T;
    throw new Failed(answer.code ?? "failed");
  }
  #post = <T>(path: string, body: unknown = {}) => this.#ask<T>("POST", path, body);

  look = () => this.#ask<{ me: Me | null; google: boolean }>("GET", "/account");

  /** `passkey` is false for someone who comes from Google. */
  async signUp(profile: PlayerCard & { language: string; adult: boolean }, passkey: boolean) {
    // Refuses a name that is taken before the phone makes a passkey for it.
    const ask = await this.#post<never>("/account/challenge", { username: profile.username });
    const made = passkey ? await this.#key(() => this.keys!.create(ask, profile.username, profile.name)) : undefined;
    return this.#post<{ me: Me; code: string | null }>("/account/signup", { ...profile, passkey: made });
  }

  async signIn() {
    const { challenge } = await this.#post<{ challenge: string }>("/account/challenge");
    const passkey = await this.#key(() => this.keys!.get(challenge));
    try {
      return await this.#post<{ me: Me }>("/account/signin", { passkey });
    } catch (e) {
      // Lets the phone forget a passkey that belongs to no account any more.
      if (e instanceof Failed && e.code === "unknownPasskey" && !this.pretend) forgetPasskey((passkey as { id: string }).id);
      throw e;
    }
  }

  async addPasskey(me: Me) {
    const ask = await this.#post<never>("/account/challenge");
    const passkey = await this.#key(() => this.keys!.create(ask, me.username, me.name));
    return this.#post<{ me: Me }>("/account/passkeys", { passkey });
  }

  async #key<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (e) {
      const name = (e as Error).name;
      throw new Failed(name === "InvalidStateError" ? "alreadyHere" : name === "NotAllowedError" || name === "AbortError" ? "cancelled" : "noPasskeys");
    }
  }

  recover = (code: string) => this.#post<{ me: Me; code: string }>("/account/recover", { code });
  signOut = (everywhere: boolean) => this.#post("/account/signout", { everywhere });
  save = (profile: { name: string; face: Portrait; language: string }) => this.#post<{ me: Me }>("/account/profile", profile);
  removeWayIn = (id: string) => this.#post<{ me: Me }>("/account/remove-way-in", { id });
  newCode = () => this.#post<{ me: Me; code: string }>("/account/recovery-code");
  remove = () => this.#post("/account/delete");
  data = () => this.#ask<Record<string, unknown>>("GET", "/account/data");
  /** Leaves the page. Only a pretend Google answers at once. */
  goToGoogle = async (): Promise<{ me: Me } | null> => {
    location.assign("/api/account/google");
    return null;
  };

  social = () => this.#ask<Social>("GET", "/friends");
  player = (username: string) => this.#ask<Profile>("GET", `/players/${encodeURIComponent(username)}`);
  history = async (username: string) => (await this.#ask<{ games: PastGame[] }>("GET", `/players/${encodeURIComponent(username)}/history`)).games;
  friend = (what: "ask" | "accept" | "decline" | "remove" | "dismiss", username: string) => this.#post<{ relation: Relation }>(`/friends/${what}`, { username });
  invite = (username: string, table: string) => this.#post("/friends/invite", { username, table });
}

const toText = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function forgetPasskey(credentialId: string) {
  const api = PublicKeyCredential as unknown as { signalUnknownCredential?: (o: object) => Promise<void> };
  void api.signalUnknownCredential?.({ rpId: location.hostname, credentialId }).catch(() => {});
}

const deviceKeys: Keys = {
  async create({ challenge, user, passkeys }, username, name) {
    const made = (await navigator.credentials.create({
      publicKey: {
        challenge: toBytes(challenge),
        rp: { id: location.hostname, name: "Pilotta" },
        user: { id: toBytes(user), name: username, displayName: name },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        excludeCredentials: passkeys.map((id) => ({ type: "public-key", id: toBytes(id) })),
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
      },
    })) as PublicKeyCredential;
    const answer = made.response as AuthenticatorAttestationResponse;
    return { id: toText(made.rawId), key: toText(answer.getPublicKey()!), alg: answer.getPublicKeyAlgorithm(), clientData: toText(answer.clientDataJSON), authenticator: toText(answer.getAuthenticatorData()) };
  },
  async get(challenge) {
    const used = (await navigator.credentials.get({ publicKey: { challenge: toBytes(challenge), rpId: location.hostname, userVerification: "required" } })) as PublicKeyCredential;
    const answer = used.response as AuthenticatorAssertionResponse;
    return { id: toText(used.rawId), clientData: toText(answer.clientDataJSON), authenticator: toText(answer.authenticatorData), signature: toText(answer.signature) };
  },
};

export function serverAccounts(): Accounts {
  const send: Send = async (method, path, body) => {
    const response = await fetch(`/api${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(12_000) });
    return { status: response.status, ...(await response.json()) };
  };
  return new Accounts(send, "PublicKeyCredential" in globalThis ? deviceKeys : null);
}
