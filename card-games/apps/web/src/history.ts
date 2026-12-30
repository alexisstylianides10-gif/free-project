import type { BotLevel } from "@cards/core";
import type { PastGame } from "./accounts.ts";
import type { Screen } from "./table.ts";

const SAVED = "cards.history";
const KEPT = 100;

/** A finished game, as this device remembers it. */
export interface Finished {
  id: string;
  game: string;
  /** Milliseconds since 1970. */
  at: number;
  place: number;
  /** My side's score, then the others, best first. */
  scores: number[];
  /** The people I played with and against. Bots are only counted. */
  partners: string[];
  rivals: string[];
  bots: number;
  level: BotLevel;
  /** The rating before and after. */
  change?: [before: number, after: number];
}

export function finishedGames(): Finished[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SAVED) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** What to remember of a game that is over. */
export function summarise(table: string, screen: Screen<unknown>, at: number): Finished | null {
  const { outcome, seat, teams, players, game, level } = screen;
  if (!outcome) return null;
  const who = players.map((p) => (p.kind === "person" ? p.name : null));
  return finished({ id: `${table}.${screen.round}`, game, at, level, seat, teams, ...outcome }, who);
}

/** The same, for a game that the server remembers. */
export function fromServer(past: PastGame, words: { guest: string; deleted: string }): Finished {
  return finished(past, past.players.map((p) => (p.kind === "bot" ? null : p.kind === "account" ? p.name! : words[p.kind])));
}

/** `who` has a name for each person, and null for bots. */
function finished({ id, game, at, level, seat, teams, places, scores, change }: Omit<PastGame, "players">, who: (string | null)[]): Finished {
  const mine = teams[seat]!;
  const others = new Map(teams.flatMap((team, i) => (team === mine ? [] : [[team, i] as const])));
  const people = (ours: boolean) => who.flatMap((name, i) => (name !== null && i !== seat && (teams[i] === mine) === ours ? [name] : []));
  return {
    id,
    game,
    at,
    place: places[seat]!,
    // A game that ended because the others left has no scores.
    scores: scores.length === 0 ? [] : [scores[seat]!, ...[...others.values()].sort((a, b) => places[a]! - places[b]!).map((i) => scores[i]!)],
    partners: people(true),
    rivals: people(false),
    bots: who.filter((name) => name === null).length,
    level,
    ...(change && { change }),
  };
}

/** Newest first. A game that is already there is not added again. */
export function remember(finished: Finished) {
  const list = finishedGames();
  if (list.some((f) => f.id === finished.id)) return;
  try {
    localStorage.setItem(SAVED, JSON.stringify([finished, ...list].slice(0, KEPT)));
  } catch {}
}
