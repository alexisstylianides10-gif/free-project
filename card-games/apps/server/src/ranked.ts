import { DAY, type Rated, SAME_OPPONENT, type Shown, isProvisional, newcomer, pausedUntil, rateGame, rested, shown } from "@cards/rating";
import type { Env } from "./env.ts";

/** What a ranked game did to one player. */
export interface Change {
  before: number;
  after: number;
  provisional: boolean;
}

/** A ranked game that ended before everyone had moved. Nobody's rating changes. */
export interface Aborted {
  aborted: string;
  leaves: { user: string; at: number }[];
}

/** A game that never ended, because something broke, keeps nobody out for longer than this. */
const STALE = DAY;

const marks = (list: readonly unknown[]) => list.map(() => "?").join(", ");

type Row = Rated & { user_id: string; game: string; played: number };

export async function ratingsIn(env: Env, game: string, users: readonly string[]): Promise<Map<string, Row>> {
  const { results } = await env.DB.prepare(`SELECT * FROM ratings WHERE game = ? AND user_id IN (${marks(users)})`).bind(game, ...users).all<Row>();
  return new Map(results.map((r) => [r.user_id, r]));
}

/** What to show for one player in one game. Someone who never played it starts at 1500. */
export async function ratingIn(env: Env, game: string, user: string, now = Date.now()): Promise<Shown> {
  return shown((await ratingsIn(env, game, [user])).get(user) ?? newcomer(now), now);
}

/** For a profile. */
export async function ratingsOf(env: Env, user: string, now = Date.now()) {
  const { results } = await env.DB.prepare("SELECT * FROM ratings WHERE user_id = ? ORDER BY game").bind(user).all<Row>();
  return results.map((r) => ({ game: r.game, played: r.played, ...shown(r, now) }));
}

/** Minutes until someone who left may play ranked again. 0 if they may now. */
export async function pauseOf(env: Env, users: readonly string[], now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(`SELECT user_id, at FROM leaves WHERE user_id IN (${marks(users)}) AND at > ?`).bind(...users, now - DAY).all<{ user_id: string; at: number }>();
  const until = Math.max(0, ...users.map((user) => pausedUntil(results.filter((l) => l.user_id === user).map((l) => l.at), now)));
  return Math.max(0, Math.ceil((until - now) / 60_000));
}

/** The side a seat was on, read inside the database. */
const side = (play: string) => `json_extract(g.teams, '$[' || ${play}.seat || ']')`;

/** Two opponents here have already played as many ranked games in 24 hours as count. */
async function playedOften(env: Env, users: readonly string[], teams: readonly number[], now: number) {
  const { results } = await env.DB.prepare(
    `SELECT a.user_id AS a, b.user_id AS b FROM plays a JOIN plays b ON b.game_id = a.game_id AND b.user_id > a.user_id JOIN games g ON g.id = a.game_id
     WHERE a.user_id IN (${marks(users)}) AND b.user_id IN (${marks(users)}) AND a.at > ? AND g.ranked AND ${side("a")} <> ${side("b")}
     GROUP BY a.user_id, b.user_id HAVING COUNT(*) >= ?`,
  ).bind(...users, ...users, now - DAY, SAME_OPPONENT).all<{ a: string; b: string }>();
  return results.some(({ a, b }) => teams[users.indexOf(a)] !== teams[users.indexOf(b)]);
}

/** Lets these players into a ranked game together, or says why not. */
export async function enterRanked(env: Env, id: string, users: readonly string[], teams: readonly number[], now = Date.now()): Promise<"ok" | "paused" | "often" | "busy"> {
  if ((await pauseOf(env, users, now)) > 0) return "paused";
  if (await playedOften(env, users, teams, now)) return "often";
  // One transaction, so two tables cannot both get the same player.
  const steps = await env.DB.batch<{ n: number }>([
    ...users.map((user) => env.DB.prepare(
      `INSERT INTO busy (user_id, game_id, since) SELECT id, ?1, ?2 FROM users WHERE id = ?3
       ON CONFLICT DO UPDATE SET game_id = ?1, since = ?2 WHERE since < ?4`,
    ).bind(id, now, user, now - STALE)),
    env.DB.prepare("SELECT COUNT(*) AS n FROM busy WHERE game_id = ?").bind(id),
  ]);
  if (steps.at(-1)!.results[0]!.n === users.length) return "ok";
  await free(env, id).run();
  return "busy";
}

/** Everyone in this game may play another ranked one. */
export const free = (env: Env, id: string) => env.DB.prepare("DELETE FROM busy WHERE game_id = ?").bind(id);

export const noteLeave = (env: Env, user: string, at: number) =>
  env.DB.prepare("INSERT OR IGNORE INTO leaves (user_id, at) SELECT id, ? FROM users WHERE id = ?").bind(at, user);

export const saveAborted = (env: Env, { aborted, leaves }: Aborted) => env.DB.batch([...leaves.map((l) => noteLeave(env, l.user, l.at)), free(env, aborted)]);

/** Works out the new ratings, and what to store for them. */
export async function rate(env: Env, { game, at, users, teams, places, left }: { game: string; at: number; users: string[]; teams: number[]; places: number[]; left: boolean[] }) {
  const known = await ratingsIn(env, game, users);
  const before = users.map((user) => rested<Rated>(known.get(user) ?? newcomer(at), at));
  const after = rateGame(before, teams, places, left);

  // Opponents are only counted until there are enough of them.
  const met = new Set<string>();
  const counting = users.filter((_, i) => isProvisional({ ...before[i]!, rd: 0 }, before[i]!.at));
  if (counting.length > 0) {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT a.user_id AS a, b.user_id AS b FROM plays a JOIN plays b ON b.game_id = a.game_id JOIN games g ON g.id = a.game_id
       WHERE a.user_id IN (${marks(counting)}) AND b.user_id IN (${marks(users)}) AND g.ranked AND g.game = ? AND ${side("a")} <> ${side("b")}`,
    ).bind(...counting, ...users, game).all<{ a: string; b: string }>();
    for (const { a, b } of results) met.add(`${a} ${b}`);
  }

  const changes: Change[] = [];
  const steps = users.map((user, i) => {
    const isNew = (other: string, j: number) => teams[j] !== teams[i] && !met.has(`${user} ${other}`);
    const { rating, rd, vol, rivals } = after[i]!;
    const now: Rated = { rating, rd, vol, at, rivals: rivals + (counting.includes(user) ? users.filter(isNew).length : 0) };
    changes.push({ before: Math.round(before[i]!.rating), after: Math.round(rating), provisional: isProvisional(now, at) });
    return env.DB.prepare(
      `INSERT INTO ratings (user_id, game, rating, rd, vol, rivals, played, at) SELECT id, ?1, ?2, ?3, ?4, ?5, 1, ?6 FROM users WHERE id = ?7
       ON CONFLICT DO UPDATE SET rating = ?2, rd = ?3, vol = ?4, rivals = ?5, played = played + 1, at = ?6`,
    ).bind(game, rating, rd, vol, now.rivals, at, user);
  });
  return { changes, steps };
}
