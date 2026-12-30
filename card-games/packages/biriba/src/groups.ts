import { type Card, JOKER, type Rank, type Suit, cardAt, isWild, rankOf, suitOf, without } from "./cards.ts";

/** Cards on the table, in order. `wild` is the place in `cards` of the one that stands for another. */
export type Group =
  | { kind: "run"; suit: Suit; /** Place of the first card: 1 is the low ace. */ low: number; cards: Card[]; wild: number | null }
  | { kind: "set"; rank: Rank; cards: Card[]; wild: number | null };

export const BIRIBA = 7;
export const FULL = 13;
export const isBiriba = (group: Group) => group.cards.length >= BIRIBA;

/**
 * Every way these cards make a group. There is more than one only when a wild
 * card can go to either end of a run, and then `low` tells them apart. A 2
 * that can be itself is never made wild: that is worth less, and it can still
 * become wild when more cards are added.
 */
export function arrange(cards: readonly Card[], sets: boolean): Group[] {
  if (cards.length < 3) return [];
  const plain = cards.filter((c) => !isWild(c));
  const first = plain[0];
  if (!first) return [];

  if (plain.length > 1 && plain.every((c) => rankOf(c) === rankOf(first))) {
    if (!sets || cards.length - plain.length > 1) return [];
    const wild = cards.filter(isWild);
    return [{ kind: "set", rank: rankOf(first), cards: [...plain, ...wild], wild: wild.length ? plain.length : null }];
  }

  const suit = suitOf(first);
  if (cards.length > FULL || plain.some((c) => suitOf(c) !== suit)) return [];
  const found: Group[] = [];
  for (let low = 1; low + cards.length - 1 <= 14; low++) {
    const left = [...cards];
    const row: (Card | null)[] = [];
    for (let i = 0; i < cards.length; i++) {
      const at = left.indexOf(cardAt(low + i, suit));
      row.push(at === -1 ? null : left.splice(at, 1)[0]!);
    }
    if (left.length > 1 || (left[0] && !isWild(left[0]))) continue;
    const gap = row.indexOf(null);
    found.push({ kind: "run", suit, low, cards: row.map((c) => c ?? left[0]!), wild: gap === -1 ? null : gap });
  }
  const clean = found.find((g) => g.wild === null);
  return clean ? [clean] : found;
}

/** Every way to add cards to a group. */
export function extend(group: Group, added: readonly Card[], sets: boolean): Group[] {
  const all = [...group.cards, ...added];
  return arrange(all, sets).filter((next) => {
    if (group.wild === null || next.wild === null) return true;
    const now = next.cards[next.wild]!;
    if (now === group.cards[group.wild]) return true;
    // A new wild card may only come in once the old one has become an ordinary 2 without its help.
    return arrange(without(all, [now])!, sets).some((g) => g.wild === null);
  });
}

/** Cards to put down: a new group, or added to the team's group number `to`. */
export interface Lay {
  to: number | null;
  cards: Card[];
  /** Where a run begins. Needed only when there is a choice. */
  low?: number;
}

/**
 * What could be put down from this hand, for bots, hints and to know whether a
 * discard pile can be used. Wild cards are tried only where they fill a gap or
 * lengthen a run, a 2 before a joker.
 */
export function candidates(hand: readonly Card[], groups: readonly Group[], sets: boolean): Lay[] {
  const count = new Map<Card, number>();
  for (const c of hand) count.set(c, (count.get(c) ?? 0) + 1);
  const twos = hand.filter((c) => c[0] === "2");
  /** One 2 and one joker that are free after `used`. */
  const wilds = (used: readonly Card[]): Card[] => {
    const two = twos.find((c) => count.get(c)! > used.filter((u) => u === c).length);
    return [...(two ? [two] : []), ...(count.has(JOKER) ? [JOKER as Card] : [])];
  };
  const found: Lay[] = [];

  const suits = new Set(hand.filter((c) => c !== JOKER).map(suitOf));
  for (const suit of suits) {
    for (let low = 1; low <= 12; low++) {
      const used: Card[] = [];
      let gaps = 0;
      for (let place = low; place <= Math.min(14, low + FULL - 1); place++) {
        const card = cardAt(place, suit);
        if (count.has(card)) used.push(card);
        else if (++gaps > 1) break;
        const length = place - low + 1;
        if (length < 3) continue;
        if (gaps === 0) found.push({ to: null, cards: [...used] });
        else for (const w of wilds(used)) found.push({ to: null, cards: [...used, w], low });
      }
    }
  }

  const ranks = new Set(hand.filter((c) => !isWild(c)).map(rankOf));
  if (sets) {
    for (const rank of ranks) {
      const same = hand.filter((c) => c !== JOKER && rankOf(c) === rank);
      if (same.length >= 3) found.push({ to: null, cards: same });
      if (same.length >= 2) for (const w of wilds([])) found.push({ to: null, cards: [...same, w] });
    }
  }

  groups.forEach((group, to) => {
    if (group.kind === "set") {
      const same = hand.filter((c) => c !== JOKER && rankOf(c) === group.rank);
      if (same.length) found.push({ to, cards: same });
      if (group.wild === null) for (const w of wilds([])) found.push({ to, cards: [...same, w] });
      return;
    }
    const { suit } = group;
    const old = group.wild === null ? null : group.cards[group.wild]!;
    const held = new Set(group.cards.flatMap((_, i) => (i === group.wild ? [] : [group.low + i])));
    const from = Math.min(...held);
    const until = Math.max(...held);
    // A 2 at the start of a run can leave its place and fill a gap instead.
    if (!old && from === 2) {
      const used: Card[] = [];
      let gaps = 0;
      for (let high = until + 1; high <= 14 && gaps < 2; high++) {
        const card = cardAt(high, suit);
        if (!count.has(card)) gaps++;
        else {
          used.push(card);
          if (gaps === 1) found.push({ to, cards: [...used], low: 3 });
        }
      }
    }
    for (let low = 1; low <= from; low++) {
      for (let high = until; high <= Math.min(14, low + FULL - 1); high++) {
        const used: Card[] = [];
        const gaps: number[] = [];
        for (let place = low; place <= high; place++) {
          if (held.has(place)) continue;
          const card = cardAt(place, suit);
          if (count.has(card)) used.push(card);
          else gaps.push(place);
        }
        const add = (cards: Card[], clean = false) => cards.length > 0 && found.push(clean ? { to, cards } : { to, cards, low });
        if (old) {
          if (gaps.length === 1) add(used);
          // The old wild 2 takes its own place in the run.
          const own = cardAt(2, suit);
          if (old === own && low <= 2 && !held.has(2)) {
            const rest = used.filter((c) => c !== own);
            const missing = gaps.filter((p) => p !== 2);
            if (missing.length === 0) add(rest, true);
            // A new wild card can only lengthen the run then.
            if (missing.length === 1 && (missing[0] === low || missing[0] === high)) for (const w of wilds(rest)) add([...rest, w]);
          }
        } else if (gaps.length === 0) add(used, true);
        else if (gaps.length === 1) for (const w of wilds(used)) add([...used, w]);
      }
    }
  });
  return found;
}
