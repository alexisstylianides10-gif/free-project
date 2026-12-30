import type { Portrait } from "@cards/core";
import { DAY, type Env, type Reply, reply } from "./env.ts";
import { ratingsOf } from "./ranked.ts";
import { type Me, USER, type User, readUser } from "./sessions.ts";

/** Games shown in a history. */
const HISTORY = 200;
const MAX_FRIENDS = 200;
const MAX_ASKED = 50;
/** An invitation to a table is shown this long. */
const INVITATION = 2 * 60 * 60 * 1000;

/** What everyone may know about a player. */
export interface Card {
  username: string;
  name: string;
  face: Portrait;
}
export const cardOf = ({ username, name, face }: User): Card => ({ username, name, face });

const cards = (rows: { username: string; name: string; face: string }[]): Card[] => rows.map(({ username, name, face }) => ({ username, name, face: JSON.parse(face) }));

export async function findUser(env: Env, username: string): Promise<User | null> {
  const row = await env.DB.prepare(`SELECT ${USER} FROM users u WHERE u.key = ?`).bind(username.toLowerCase()).first<never>();
  return row && readUser(row);
}

type Relation = "me" | "friend" | "asked" | "asksYou" | "none";
async function relationOf(env: Env, me: Me | null, them: User): Promise<Relation> {
  if (!me) return "none";
  if (me.id === them.id) return "me";
  const { results } = await env.DB.prepare(
    `SELECT 'friend' AS r FROM friends WHERE user_id = ?1 AND friend_id = ?2
     UNION ALL SELECT 'asksYou' FROM requests WHERE from_id = ?2 AND to_id = ?1 AND NOT declined
     UNION ALL SELECT 'asked' FROM requests WHERE from_id = ?1 AND to_id = ?2`,
  ).bind(me.id, them.id).all<{ r: Relation }>();
  return results[0]?.r ?? "none";
}

export const statsOf = async (env: Env, id: string) =>
  (await env.DB.prepare("SELECT game, versus, played, won, streak, best FROM stats WHERE user_id = ? ORDER BY game, versus DESC").bind(id).all()).results;

export async function profile(env: Env, me: Me | null, them: User): Promise<Reply> {
  const [relation, stats, ratings] = await Promise.all([relationOf(env, me, them), statsOf(env, them.id), ratingsOf(env, them.id)]);
  return reply(200, { ...cardOf(them), since: them.since, relation, stats, ratings });
}

/** Newest first. Names are looked up now, so a deleted account leaves none behind. */
export async function historyOf(env: Env, id: string) {
  const mine = "SELECT game_id FROM plays WHERE user_id = ?1 ORDER BY at DESC LIMIT ?2";
  const [games, people] = await env.DB.batch([
    env.DB.prepare(`SELECT g.*, p.seat, p.before, p.after FROM plays p JOIN games g ON g.id = p.game_id WHERE p.user_id = ?1 ORDER BY p.at DESC LIMIT ?2`).bind(id, HISTORY),
    env.DB.prepare(`SELECT p.game_id, p.seat, u.username, u.name FROM plays p JOIN users u ON u.id = p.user_id WHERE p.game_id IN (${mine})`).bind(id, HISTORY),
  ]);
  const names = new Map((people!.results as { game_id: string; seat: number; username: string; name: string }[]).map((p) => [`${p.game_id} ${p.seat}`, p]));
  return (games!.results as { id: string; game: string; at: number; level: string; seat: number; seats: string; teams: string; places: string; scores: string; ranked: number; before: number | null; after: number | null }[]).map((g) => {
    const [seats, teams, places, scores] = [g.seats, g.teams, g.places, g.scores].map((text) => JSON.parse(text)) as [string[], number[], number[], number[]];
    const player = (kind: string, seat: number) => {
      const known = names.get(`${g.id} ${seat}`);
      return kind !== "account" ? { kind } : known ? { kind, username: known.username, name: known.name } : { kind: "deleted" };
    };
    return { id: g.id, game: g.game, at: g.at, level: g.level, seat: g.seat, teams, places, scores, players: seats.map(player), ...(g.ranked && { change: [g.before, g.after] }) };
  });
}

export async function history(env: Env, me: Me | null, them: User): Promise<Reply> {
  if (!["me", "friend"].includes(await relationOf(env, me, them))) return reply(403, { code: "friendsOnly" });
  return reply(200, { games: await historyOf(env, them.id) });
}

/** Friends, who asks to be one, whom I asked, and invitations to tables. */
export async function friends(env: Env, me: Me): Promise<Reply> {
  const people = (sql: string) => env.DB.prepare(`SELECT u.username, u.name, u.face ${sql}`);
  const [list, asking, asked, invitations] = await env.DB.batch([
    people("FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? ORDER BY u.key").bind(me.id),
    people("FROM requests r JOIN users u ON u.id = r.from_id WHERE r.to_id = ? AND NOT r.declined ORDER BY r.at").bind(me.id),
    // Someone who was declined is not told.
    people("FROM requests r JOIN users u ON u.id = r.to_id WHERE r.from_id = ? ORDER BY r.at").bind(me.id),
    env.DB.prepare("SELECT u.username, u.name, u.face, i.code, i.game FROM invitations i JOIN users u ON u.id = i.from_id WHERE i.to_id = ? AND i.at > ? ORDER BY i.at DESC").bind(me.id, Date.now() - INVITATION),
  ]);
  const rows = (r: D1Result | undefined) => cards(r!.results as never);
  return reply(200, {
    friends: rows(list),
    asking: rows(asking),
    asked: rows(asked),
    invitations: (invitations!.results as { username: string; name: string; face: string; code: string; game: string }[]).map(({ code, game, ...who }) => ({ ...cards([who])[0], table: code, game })),
  });
}

const befriend = (env: Env, a: string, b: string) => [
  env.DB.prepare("INSERT OR IGNORE INTO friends (user_id, friend_id) VALUES (?1, ?2), (?2, ?1)").bind(a, b),
  env.DB.prepare("DELETE FROM requests WHERE (from_id = ?1 AND to_id = ?2) OR (from_id = ?2 AND to_id = ?1)").bind(a, b),
];
const countFriends = async (env: Env, id: string) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM friends WHERE user_id = ?").bind(id).first<number>("n"))!;

export async function ask(env: Env, me: Me, them: User): Promise<Reply> {
  const relation = await relationOf(env, me, them);
  if (relation === "me") return reply(400, { code: "thatIsYou" });
  if (relation === "friend" || relation === "asked") return reply(200, { relation });
  if ((await countFriends(env, me.id)) >= MAX_FRIENDS) return reply(409, { code: "tooManyFriends" });
  if (relation === "asksYou") return accept(env, me, them);
  const asked = await env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE from_id = ?").bind(me.id).first<number>("n");
  if (asked! >= MAX_ASKED) return reply(409, { code: "tooManyAsked" });
  await env.DB.prepare("INSERT OR IGNORE INTO requests (from_id, to_id, at) VALUES (?, ?, ?)").bind(me.id, them.id, Date.now()).run();
  return reply(200, { relation: "asked" });
}

export async function accept(env: Env, me: Me, them: User): Promise<Reply> {
  const asked = await env.DB.prepare("SELECT 1 FROM requests WHERE from_id = ? AND to_id = ?").bind(them.id, me.id).first();
  if (!asked) return reply(404, { code: "noRequest" });
  if ((await countFriends(env, me.id)) >= MAX_FRIENDS || (await countFriends(env, them.id)) >= MAX_FRIENDS) return reply(409, { code: "tooManyFriends" });
  await env.DB.batch(befriend(env, me.id, them.id));
  return reply(200, { relation: "friend" });
}

export async function decline(env: Env, me: Me, them: User): Promise<Reply> {
  await env.DB.prepare("UPDATE requests SET declined = 1 WHERE from_id = ? AND to_id = ?").bind(them.id, me.id).run();
  return reply(200, { relation: "none" });
}

/** Ends a friendship, or takes back a request. */
export async function unfriend(env: Env, me: Me, them: User): Promise<Reply> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM friends WHERE (user_id = ?1 AND friend_id = ?2) OR (user_id = ?2 AND friend_id = ?1)").bind(me.id, them.id),
    // A declined request stays, or asking again and again would work.
    env.DB.prepare("DELETE FROM requests WHERE from_id = ? AND to_id = ? AND NOT declined").bind(me.id, them.id),
    env.DB.prepare("DELETE FROM invitations WHERE (to_id = ?1 AND from_id = ?2) OR (to_id = ?2 AND from_id = ?1)").bind(me.id, them.id),
  ]);
  return reply(200, { relation: "none" });
}

/** Shows a friend an invitation to the table where I sit. */
export async function invite(env: Env, me: Me, them: User, code: string): Promise<Reply> {
  if ((await relationOf(env, me, them)) !== "friend") return reply(403, { code: "friendsOnly" });
  const game = await env.TABLES.getByName(code).gameFor(me.id);
  if (!game) return reply(404, { code: "noTable" });
  await env.DB.prepare("INSERT OR REPLACE INTO invitations (to_id, from_id, code, game, at) VALUES (?, ?, ?, ?, ?)").bind(them.id, me.id, code, game, Date.now()).run();
  return reply(200, {});
}

/** Puts an invitation away. */
export async function dismiss(env: Env, me: Me, them: User): Promise<Reply> {
  await env.DB.prepare("DELETE FROM invitations WHERE to_id = ? AND from_id = ?").bind(me.id, them.id).run();
  return reply(200, {});
}

/** Everything that belongs to one account. */
export const removeUser = (env: Env, id: string) =>
  env.DB.batch(
    [
      "DELETE FROM games WHERE id IN (SELECT game_id FROM plays WHERE user_id = ?1) AND NOT EXISTS (SELECT 1 FROM plays p WHERE p.game_id = games.id AND p.user_id <> ?1)",
      "DELETE FROM plays WHERE user_id = ?1",
      "DELETE FROM stats WHERE user_id = ?1",
      "DELETE FROM ratings WHERE user_id = ?1",
      "DELETE FROM leaves WHERE user_id = ?1",
      "DELETE FROM busy WHERE user_id = ?1",
      "DELETE FROM invitations WHERE to_id = ?1 OR from_id = ?1",
      "DELETE FROM requests WHERE to_id = ?1 OR from_id = ?1",
      "DELETE FROM friends WHERE user_id = ?1 OR friend_id = ?1",
      "DELETE FROM sessions WHERE user_id = ?1",
      "DELETE FROM google WHERE user_id = ?1",
      "DELETE FROM passkeys WHERE user_id = ?1",
      "DELETE FROM users WHERE id = ?1",
    ].map((sql) => env.DB.prepare(sql).bind(id)),
  );

/** Accounts and games are kept for 24 months after the last visit and the last move. */
const KEEP = 730 * DAY;

/** Runs once a week. */
export async function tidy(env: Env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tickets WHERE expires < ?").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE seen < ?").bind(now - 90 * DAY),
    env.DB.prepare("DELETE FROM invitations WHERE at < ?").bind(now - INVITATION),
    env.DB.prepare("DELETE FROM leaves WHERE at < ?").bind(now - DAY),
    env.DB.prepare("DELETE FROM busy WHERE since < ?").bind(now - DAY),
    env.DB.prepare("DELETE FROM plays WHERE at < ?").bind(now - KEEP),
    env.DB.prepare("DELETE FROM games WHERE at < ?").bind(now - KEEP),
  ]);
  const { results } = await env.DB.prepare("SELECT id FROM users WHERE seen < ? LIMIT 40").bind(now - KEEP).all<{ id: string }>();
  for (const { id } of results) await removeUser(env, id);
}
