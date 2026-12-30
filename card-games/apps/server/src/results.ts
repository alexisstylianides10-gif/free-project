import type { Outcome } from "@cards/core";
import type { Env } from "./env.ts";
import { type Change, free, noteLeave, rate } from "./ranked.ts";

/** A finished game, on its way from the table to the database. */
export interface Result extends Outcome {
  id: string;
  game: string;
  at: number;
  level: string;
  teams: number[];
  /** By seat. An object for someone with an account. */
  seats: ("bot" | "guest" | { user: string })[];
  /** Set for a ranked game: when each seat was left, or null. Then every seat has an account. */
  left?: (number | null)[];
}

/** Whether a person played on another side. Only then does a game count as one against people. */
export const againstPeople = ({ seats, teams }: Pick<Result, "seats" | "teams">, seat: number) =>
  seats.some((s, i) => s !== "bot" && teams[i] !== teams[seat]);

/**
 * Stores a result for everyone with an account. Doing it again changes nothing.
 * Returns the new ratings by seat after a ranked game.
 */
export async function saveResult(env: Env, result: Result): Promise<Change[] | null> {
  const { id, game, at, level, teams, places, scores, seats, left } = result;
  const people = seats.flatMap((s, seat) => (typeof s === "object" ? [{ user: s.user, seat }] : []));
  if (people.length === 0) return null;
  const rated = left ? await rate(env, { game, at, users: people.map((p) => p.user), teams, places, left: left.map((l) => l !== null) }) : null;
  const kinds = seats.map((s) => (typeof s === "object" ? "account" : s));
  try {
    // One transaction. If the game is already there, the first line fails and nothing is counted twice.
    await env.DB.batch([
      env.DB.prepare("INSERT INTO games (id, game, at, level, seats, teams, places, scores, ranked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
        id, game, at, level, JSON.stringify(kinds), JSON.stringify(teams), JSON.stringify(places), JSON.stringify(scores), left ? 1 : 0,
      ),
      ...people.flatMap(({ user, seat }) => {
        const won = places[seat] === 1 ? 1 : 0;
        const change = rated?.changes[seat];
        // An account that was deleted in the meantime gets no new rows.
        return [
          env.DB.prepare("INSERT INTO plays (user_id, at, game_id, seat, before, after) SELECT id, ?, ?, ?, ?, ? FROM users WHERE id = ?").bind(at, id, seat, change?.before ?? null, change?.after ?? null, user),
          env.DB.prepare(
            `INSERT INTO stats (user_id, game, versus, played, won, streak, best) SELECT id, ?1, ?2, 1, ?3, ?3, ?3 FROM users WHERE id = ?4
             ON CONFLICT DO UPDATE SET played = played + 1, won = won + ?3,
               streak = CASE WHEN ?3 THEN streak + 1 ELSE 0 END, best = MAX(best, CASE WHEN ?3 THEN streak + 1 ELSE 0 END)`,
          ).bind(game, againstPeople(result, seat) ? "people" : "bots", won, user),
        ];
      }),
      ...(rated ? [...rated.steps, ...people.flatMap(({ user, seat }) => (left![seat] ? [noteLeave(env, user, left![seat]!)] : [])), free(env, id)] : []),
    ]);
    return rated && rated.changes;
  } catch (e) {
    if (!/UNIQUE constraint failed: games\.id/.test(String(e))) throw e;
    return null;
  }
}
