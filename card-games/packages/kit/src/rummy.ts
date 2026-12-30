import { type Card, JOKER, RANKS, SUITS, type Suit, pack, rankOf, suitOf } from "./cards.ts";

// What Koum Kan and Thanasis share: two packs, sets, runs and wild cards.

export type IsWild = (card: Card) => boolean;
export const onlyJokers: IsWild = (card) => card === JOKER;
export const twoPacks = (jokers: number): Card[] => [...pack(), ...pack(), ...Array<Card>(jokers).fill(JOKER)];

/** Cards that belong together, in order. At most one of them is wild. */
export interface Group {
  kind: "set" | "run";
  cards: Card[];
  /** The place of the card that stands for another. */
  wild: number | null;
}

/** What a card costs in the hand at the end. */
export function costOf(card: Card): number {
  if (card === JOKER) return 20;
  const rank = rankOf(card);
  return rank === "A" ? 1 : "TJQK".includes(rank) ? 10 : Number(rank);
}
export const costIn = (cards: readonly Card[]) => cards.reduce((sum, c) => sum + costOf(c), 0);

/** Places in a run: an ace is 1 or 14. */
const placeOf = (card: Card) => RANKS.indexOf(rankOf(card) as "A") + 2;

/** The group that these cards make, or null. Sets have different suits. A wild card goes to the high end of a run if it has the choice. */
export function arrange(cards: readonly Card[], isWild: IsWild = onlyJokers): Group | null {
  if (cards.length < 3 || cards.length > 14) return null;
  const wilds = [-1, ...cards.flatMap((c, i) => (isWild(c) ? [i] : []))];
  for (const at of wilds) {
    const plain = cards.filter((_, i) => i !== at);
    if (plain.includes(JOKER) || plain.length < 2) continue;
    const wild = at === -1 ? [] : [cards[at]!];
    if (plain.every((c) => rankOf(c) === rankOf(plain[0]!))) {
      if (cards.length > 4 || new Set(plain.map(suitOf)).size < plain.length) continue;
      return { kind: "set", cards: [...plain, ...wild], wild: wild.length ? plain.length : null };
    }
    if (plain.some((c) => suitOf(c) !== suitOf(plain[0]!))) continue;
    for (const low of [false, true]) {
      const place = (c: Card) => (rankOf(c) === "A" && low ? 1 : placeOf(c));
      const row = [...plain].sort((a, b) => place(a) - place(b));
      const steps = row.slice(1).map((c, i) => place(c) - place(row[i]!));
      if (steps.some((s) => s < 1 || s > 2)) continue;
      const gaps = steps.filter((s) => s === 2).length;
      if (gaps > wild.length) continue;
      if (wild.length === 0) return { kind: "run", cards: row, wild: null };
      const gap = steps.indexOf(2);
      const spot = gap !== -1 ? gap + 1 : place(row.at(-1)!) < 14 ? row.length : place(row[0]!) > 1 ? 0 : -1;
      if (spot === -1) continue;
      return { kind: "run", cards: [...row.slice(0, spot), ...wild, ...row.slice(spot)], wild: spot };
    }
  }
  return null;
}

interface Found {
  mask: number;
  cost: number;
}

/** Every group in a hand of up to 14 cards, as bits. */
function groupsIn(hand: readonly Card[], isWild: IsWild): Found[] {
  const masks = new Set<number>();
  const wilds = hand.flatMap((c, i) => (isWild(c) ? [i] : []));
  const at = (rank: string, suit: Suit) => hand.flatMap((c, i) => (c === rank + suit ? [i] : []));
  for (const rank of RANKS) {
    const own = SUITS.map((s) => at(rank, s));
    const go = (s: number, mask: number, count: number, wild: boolean) => {
      if (count >= 3) masks.add(mask);
      if (count === 2 && !wild) for (const w of wilds) if (!(mask & (1 << w))) masks.add(mask | (1 << w));
      if (count === 3 && !wild) for (const w of wilds) if (!(mask & (1 << w))) masks.add(mask | (1 << w));
      for (let i = s; i < 4; i++) for (const c of own[i]!) go(i + 1, mask | (1 << c), count + 1, wild);
    };
    go(0, 0, 0, false);
  }
  for (const suit of SUITS) {
    const own = Array.from({ length: 15 }, (_, p) => (p === 0 ? [] : at(p === 1 ? "A" : RANKS[p - 2]!, suit)));
    const go = (p: number, mask: number, count: number, plain: number, wild: boolean) => {
      if (count >= 3 && plain >= 2) masks.add(mask);
      if (p > 14 || count >= 13) return;
      for (const c of own[p]!) if (!(mask & (1 << c))) go(p + 1, mask | (1 << c), count + 1, plain + 1, wild);
      if (!wild) for (const w of wilds) if (!(mask & (1 << w))) go(p + 1, mask | (1 << w), count + 1, plain, true);
    };
    for (let p = 1; p <= 13; p++) go(p, 0, 0, 0, false);
  }
  return [...masks].map((mask) => ({ mask, cost: hand.reduce((sum, c, i) => (mask & (1 << i) ? sum + costOf(c) : sum), 0) }));
}

const pick = (hand: readonly Card[], mask: number) => hand.filter((_, i) => mask & (1 << i));

/** Different groups that this hand can put down, each with its cards sorted. */
export function allGroups(hand: readonly Card[], isWild: IsWild = onlyJokers): Card[][] {
  const found = new Map<string, Card[]>();
  for (const { mask } of groupsIn(hand, isWild)) {
    const cards = pick(hand, mask).sort();
    found.set(cards.join(), cards);
  }
  return [...found.values()];
}

export interface Split {
  groups: Card[][];
  rest: Card[];
  cost: number;
}

/** Splits hands into groups so that the cards left over cost least. Can leave out one card after the other without starting again. */
export function splitter(hand: readonly Card[], isWild: IsWild = onlyJokers) {
  const groups = groupsIn(hand, isWild);
  const known = new Map<number, { saved: number; group: number }>();
  const solve = (mask: number): { saved: number; group: number } => {
    if (mask === 0) return { saved: 0, group: 0 };
    const old = known.get(mask);
    if (old) return old;
    const low = mask & -mask;
    let best = { saved: solve(mask & ~low).saved, group: 0 };
    for (const g of groups) {
      if (!(g.mask & low) || (g.mask & mask) !== g.mask) continue;
      // A little for each card, so that a full hand is always preferred.
      const saved = g.cost + 0.01 + solve(mask & ~g.mask).saved;
      if (saved > best.saved) best = { saved, group: g.mask };
    }
    known.set(mask, best);
    return best;
  };
  return (without = -1): Split => {
    let mask = (1 << hand.length) - 1;
    if (without >= 0) mask &= ~(1 << without);
    const out: Card[][] = [];
    const rest: Card[] = [];
    while (mask) {
      const { group } = solve(mask);
      const low = mask & -mask;
      if (group) out.push(pick(hand, group));
      else rest.push(...pick(hand, low));
      mask &= ~(group || low);
    }
    return { groups: out.map((g) => arrange(g, isWild)!.cards), rest, cost: costIn(rest) };
  };
}
export const split = (hand: readonly Card[], isWild: IsWild = onlyJokers) => splitter(hand, isWild)();

/** How promising a split hand is. `left` tells how many copies of a card may still come. */
export function promise({ groups, rest }: Split, isWild: IsWild, left: (card: Card) => number, thrift = 0.3): number {
  let sum = groups.flat().length * 9;
  rest.forEach((a, i) => {
    if (isWild(a)) return void (sum += 14);
    sum -= costOf(a) * thrift;
    for (const b of rest.slice(i + 1)) {
      if (isWild(b)) continue;
      if (rankOf(a) === rankOf(b)) {
        if (suitOf(a) !== suitOf(b)) sum += SUITS.reduce((n, s) => (s === suitOf(a) || s === suitOf(b) ? n : n + left(rankOf(a) + s)), 0) * 0.9;
        continue;
      }
      if (suitOf(a) !== suitOf(b)) continue;
      const [x, y] = [placeOf(a), placeOf(b)].sort((p, q) => p - q) as [number, number];
      const near = (p: number) => (p < 1 || p > 14 ? 0 : left((p === 1 ? "A" : RANKS[p - 2]!) + suitOf(a)));
      if (y - x === 1) sum += (near(x - 1) + near(y + 1)) * 0.9;
      else if (y - x === 2) sum += near(x + 1) * 0.9;
      else if (y === 14 && x <= 3) sum += (x === 2 ? near(3) : near(2)) * 0.9;
    }
  });
  return sum;
}
