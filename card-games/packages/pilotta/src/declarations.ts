import { type Card, RANKS, type Suit, SUITS, rankOf, suitOf } from "./cards.ts";

/** RULES.md section 7. Cards are listed from the highest down. */
export interface Declaration {
  kind: "run" | "four";
  cards: Card[];
  points: number;
}

/** Best first, for fours worth the same (Q7). */
const FOUR_ORDER = "J9ATKQ";

const fourPoints = (rank: string) => (rank === "J" ? 200 : rank === "9" ? 150 : 100);
const runPoints = (length: number) => (length >= 5 ? 100 : length === 4 ? 50 : 20);

function fours(hand: readonly Card[]): Declaration[] {
  return [...FOUR_ORDER].flatMap((rank): Declaration[] => {
    const cards = hand.filter((c) => rankOf(c) === rank);
    return cards.length === 4 ? [{ kind: "four", cards, points: fourPoints(rank) }] : [];
  });
}

/** Unbroken runs of three or more. A long run is never split (Q5). */
function runs(hand: readonly Card[]): Declaration[] {
  const found: Declaration[] = [];
  for (const suit of SUITS) {
    let run: Card[] = [];
    for (const rank of [...RANKS, null]) {
      const card: Card | null = rank && `${rank}${suit}`;
      if (card && hand.includes(card)) {
        run.unshift(card);
      } else {
        if (run.length >= 3) found.push({ kind: "run", cards: run, points: runPoints(run.length) });
        run = [];
      }
    }
  }
  return found;
}

/**
 * The declarations worth the most together. No card is used twice, so four
 * tens may shorten a run that also needs a ten.
 */
export function findDeclarations(hand: readonly Card[]): Declaration[] {
  const all = fours(hand);
  let best: Declaration[] = [];
  let bestPoints = -1;
  for (let mask = (1 << all.length) - 1; mask >= 0; mask--) {
    const chosen = all.filter((_, i) => mask & (1 << i));
    const used = new Set(chosen.flatMap((d) => d.cards));
    const set = [...chosen, ...runs(hand.filter((c) => !used.has(c)))];
    const points = declarationPoints(set);
    if (points > bestPoints) [best, bestPoints] = [set, points];
  }
  return best;
}

export const declarationPoints = (list: readonly Declaration[]) => list.reduce((sum, d) => sum + d.points, 0);

/** Positive if `a` is higher, negative if `b` is, 0 if they are exactly equal. */
export function compareDeclarations(a: Declaration, b: Declaration, trump: Suit): number {
  const key = (d: Declaration) => {
    const top = d.cards[0]!;
    return d.kind === "four"
      ? [1, d.points, -FOUR_ORDER.indexOf(rankOf(top))]
      : [0, d.cards.length, RANKS.indexOf(rankOf(top)), suitOf(top) === trump ? 1 : 0];
  };
  const [ka, kb] = [key(a), key(b)];
  for (let i = 0; i < ka.length; i++) {
    const diff = ka[i]! - (kb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The team whose declarations count, or null if nobody's do. */
export function declarationWinner(byTeam: readonly [Declaration[], Declaration[]], trump: Suit): 0 | 1 | null {
  const best = (list: Declaration[]) =>
    list.reduce<Declaration | null>((top, d) => (!top || compareDeclarations(d, top, trump) > 0 ? d : top), null);
  const [a, b] = [best(byTeam[0]), best(byTeam[1])];
  if (!a || !b) return a ? 0 : b ? 1 : null;
  const diff = compareDeclarations(a, b, trump);
  return diff > 0 ? 0 : diff < 0 ? 1 : null;
}
