import type { Keeper } from "./keeper.ts";
import type { Table } from "./table.ts";

export interface Env {
  /** Tables opened, seats taken and sign-ins from one address. */
  VISITORS: RateLimit;
  /** Hints and reviews for one player, which take the server real work. */
  COACH: RateLimit;
  /** Profiles looked up and friends asked. */
  LOOKUPS: RateLimit;
  TABLES: DurableObjectNamespace<Table>;
  KEEPER: DurableObjectNamespace<Keeper>;
  DB: D1Database;
  /** Set both to offer signing in with Google. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

/** `body` is JSON text that is safe to send to the player who asked. */
export interface Reply {
  status: number;
  body: string;
  /** Cookies to set. */
  cookies?: string[];
}
export const reply = (status: number, body: unknown, cookies?: string[]): Reply => ({ status, body: JSON.stringify(body), ...(cookies && { cookies }) });

export const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;
