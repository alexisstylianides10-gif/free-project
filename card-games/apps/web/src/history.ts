import type { BotLevel } from "@cards/core";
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
  const { outcome, seat, teams, players } = screen;
  if (!outcome) return null;
  const mine = teams[seat]!;
  const others = new Map(teams.flatMap((team, i) => (team === mine ? [] : [[team, i] as const])));
  const people = (ours: boolean) => players.flatMap((p, i) => (p.kind === "person" && i !== seat && (teams[i] === mine) === ours ? [p.name] : []));
  return {
    id: `${table}.${screen.round}`,
    game: screen.game,
    at,
    place: outcome.places[seat]!,
    scores: [outcome.scores[seat]!, ...[...others.values()].sort((a, b) => outcome.places[a]! - outcome.places[b]!).map((i) => outcome.scores[i]!)],
    partners: people(true),
    rivals: people(false),
    bots: players.filter((p) => p.kind === "bot").length,
    level: screen.level,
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
