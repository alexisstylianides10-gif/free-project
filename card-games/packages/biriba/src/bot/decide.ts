import { type BotLevel, type RandomInt, shuffle } from "@cards/core";
import { type Card, DECK, isWild, without } from "../cards.ts";
import { type Action, type BotInput, type View, afterTaking, positionIn, teamOf } from "../game.ts";
import { type Group, type Lay, candidates, extend, isBiriba } from "../groups.ts";
import { type Position, canDiscard, lay } from "../turn.ts";
import { TASTE, type Taste, groupWorth, handWorth } from "./value.ts";

/** The rest of a turn: what to put down, then what to throw. */
export interface Plan {
  lays: Lay[];
  /** Null when the hand is empty and a biribaki comes first. */
  discard: Card | null;
  value: number;
}

interface Skill {
  taste: Taste;
  /** Points by which a judgement may be off. */
  noise: number;
  /** Lines followed at each step. */
  width: number;
  /** Draws imagined to compare with taking the pile. */
  draws: number;
}

export const SKILLS: Record<BotLevel, Skill> = {
  easy: { taste: { ...TASTE, danger: 0, bait: 0, biribaki: 60, slim: 0, near: 4, gap: 0 }, noise: 65, width: 1, draws: 1 },
  medium: { taste: { ...TASTE, danger: 0.15, bait: 0, slim: 2 }, noise: 14, width: 1, draws: 2 },
  hard: { taste: TASTE, noise: 0, width: 4, draws: 8 },
};

export interface Mind {
  view: View;
  known: Card[][];
  skill: Skill;
  /** From 1 with a full draw pile to 0. */
  left: number;
  /** How soon the hand may end, from 0 to 1. */
  urgency: number;
  closing: number;
  groupWorths: Map<Group, number>;
}

export function think({ view, known }: BotInput, skill: Skill): Mind {
  const seats = view.handSizes.length;
  const me = teamOf(view.seat);
  const them = me === 0 ? 1 : 0;
  const left = view.deckLeft / (DECK.length - 1 - 22 - 11 * seats);
  const theirs = view.handSizes.filter((_, s) => teamOf(s) === them);
  const near = view.biribaki[them] !== null ? Math.max(0, 1 - Math.min(...theirs) / 8) : view.groups[them].some(isBiriba) ? 0.1 : 0;
  // What the hand would bring if it ended with my discard: about 8 points for each card still held.
  const partner = view.handSizes.reduce((sum, n, s) => sum + (s !== view.seat && teamOf(s) === me ? n : 0), 0);
  const closing = 100 + 8 * (theirs.reduce((a, b) => a + b, 0) - partner) + (view.biribaki[them] === null ? 100 : 0);
  return { view, known, skill, left, urgency: Math.min(1, near + (left < 0.15 ? 0.4 : 0)), closing, groupWorths: new Map() };
}

function worthOf(mind: Mind, group: Group): number {
  let worth = mind.groupWorths.get(group);
  if (worth === undefined) mind.groupWorths.set(group, (worth = groupWorth(group, mind.view.kozi, mind.left, mind.skill.taste)));
  return worth;
}

/** What the others could gain from this card on the pile. */
export function dangerOf(mind: Mind, card: Card): number {
  const { view, known, skill } = mind;
  const them = teamOf(view.seat) === 0 ? 1 : 0;
  let gain = isWild(card) ? 40 : 0;
  for (const group of view.groups[them]) {
    for (const next of extend(group, [card], view.options.sets)) gain = Math.max(gain, worthOf(mind, next) - worthOf(mind, group));
  }
  // The next player can use it with cards everyone saw them take.
  const held = known[(view.seat + 1) % view.handSizes.length]!;
  if (held.length > 1 && candidates([...held, card], [], view.options.sets).some((c) => c.cards.includes(card))) gain += 25;
  return gain * skill.taste.danger + (gain > 5 ? view.pile.length * skill.taste.bait : 0);
}

const restWorth = (mind: Mind, position: Position, hand: readonly Card[]) => {
  const { taste } = mind.skill;
  const slim = !position.hasBiribaki && position.groups.some(isBiriba) ? taste.slim * hand.length : 0;
  return handWorth(hand, position.sets, mind.urgency, taste) - slim;
};

/** The best way to end the turn from here without putting down anything else. */
function finish(mind: Mind, position: Position & { emptied?: boolean }, random: RandomInt): { discard: Card | null; value: number } | null {
  const table = position.groups.reduce((sum, g) => sum + worthOf(mind, g), 0);
  const { taste, noise } = mind.skill;
  if (position.emptied) return { discard: null, value: table + taste.biribaki + 30 };
  if (position.mustUse.length > 0 || !canDiscard(position)) return null;
  let best: { discard: Card | null; value: number } | null = null;
  for (const card of new Set(position.hand)) {
    if (card === position.barred) continue;
    const hand = without(position.hand, [card])!;
    let value = table;
    if (hand.length > 0) value += restWorth(mind, position, hand) - dangerOf(mind, card);
    else value += position.hasBiribaki ? mind.closing : taste.biribaki;
    if (noise) value += (random(2001) / 1000 - 1) * noise;
    if (!best || value > best.value) best = { discard: card, value };
  }
  return best;
}

/** Looks for the best way to play the rest of the turn. */
export function plan(mind: Mind, start: Position, random: RandomInt): Plan | null {
  let best: Plan | null = null;
  let lines: { position: Position & { emptied?: boolean }; lays: Lay[] }[] = [{ position: start, lays: [] }];
  const met = new Set<string>();
  while (lines.length > 0) {
    const next: { position: Position & { emptied?: boolean }; lays: Lay[]; value: number }[] = [];
    for (const { position, lays } of lines) {
      const end = finish(mind, position, random);
      if (end && (!best || end.value > best.value)) best = { lays, ...end };
      if (position.emptied) continue;
      for (const move of candidates(position.hand, position.groups, position.sets)) {
        const after = lay(position, move);
        if (!after.ok) continue;
        const key = after.value.groups.map((g) => `${g.kind === "run" ? g.low : ""}${g.cards}`).sort().join("|");
        if (met.has(key)) continue;
        met.add(key);
        const table = after.value.groups.reduce((sum, g) => sum + worthOf(mind, g), 0);
        next.push({ position: after.value, lays: [...lays, move], value: table + restWorth(mind, after.value, after.value.hand) });
      }
    }
    lines = next.sort((a, b) => b.value - a.value).slice(0, mind.skill.width);
  }
  return best;
}

/** Cards nobody has shown: in a hand, in a biribaki or still to be drawn. */
export function unseen({ view, known }: Mind): Card[] {
  const seen = [...view.hand, ...view.pile, ...view.groups.flat().flatMap((g) => g.cards), ...known.flatMap((k, s) => (s === view.seat ? [] : k))];
  return without(DECK, seen) ?? [];
}

export interface Drawing {
  take: Plan | null;
  /** The average over imagined draws. Null when there is nothing to draw. */
  draw: number | null;
}

/** Compares taking the pile with drawing a card. */
export function compare(mind: Mind, random: RandomInt): Drawing {
  const { view, skill } = mind;
  const position = positionIn(view);
  const taken = afterTaking(view);
  const take = taken && plan(mind, taken, random);
  if (view.deckLeft === 0) return { take, draw: null };
  const cards = shuffle(unseen(mind), random).slice(0, skill.draws);
  const values = cards.map((c) => plan(mind, { ...position, hand: [...position.hand, c] }, random)!.value);
  return { take, draw: values.reduce((a, b) => a + b, 0) / values.length };
}

/** What passing leaves: everything as it is. */
export const standing = (mind: Mind) => {
  const position = positionIn(mind.view);
  return position.groups.reduce((sum, g) => sum + worthOf(mind, g), 0) + restWorth(mind, position, position.hand);
};

export function decide(input: BotInput, level: BotLevel, random: RandomInt): Action | null {
  const { legal } = input.view;
  if (!legal) return null;
  const mind = think(input, SKILLS[level]);
  if (legal.phase === "draw") {
    if (!legal.take) return { type: legal.draw ? "draw" : "pass" };
    const { take, draw } = compare(mind, random);
    if (take && take.value > (draw ?? standing(mind))) return { type: "take" };
    return { type: draw === null ? "pass" : "draw" };
  }
  const best = plan(mind, positionIn(input.view), random)!;
  return best.lays.length > 0 ? { type: "lay", ...best.lays[0]! } : { type: "discard", card: best.discard! };
}

