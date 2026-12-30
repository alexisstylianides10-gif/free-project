// Finds good weights for the bots by letting changed ones play against the best so far. Arguments: seconds, first seed, seats.
import { type RandomInt, seededRandom, shuffle } from "@cards/core";
import { DECK, rankOf, suitOf } from "../src/cards.ts";
import { WEIGHTS, type Weights, bestSuit, simple } from "../src/bot/policy.ts";
import { HAND, PER_SEVEN, isSpecial, worth } from "../src/rules.ts";

const [secs = "50", first = "1", only = "0"] = process.argv.slice(2);
/** One round with quick rules. Returns how many more points the others keep than `me`. */
function round(weights: Weights[], me: number, start: number, random: RandomInt) {
  const n = weights.length;
  let deck = shuffle(DECK, random);
  const hands = weights.map(() => deck.splice(0, HAND));
  let top = deck.splice(deck.findIndex((c) => !isSpecial(c)), 1)[0]!, suit = suitOf(top), due = 0, used: typeof deck = [];
  let turn = start;
  const draw = (k: number) => { for (; k > 0; k--) { if (!deck.length) { deck = shuffle(used, random); used = []; } const c = deck.pop(); if (c) hands[turn]!.push(c); } };
  for (let i = 0; i < 300; i++) {
    const pick = () => simple({ hands, spot: { top, suit, due }, turn }, weights[turn]!);
    let card = pick();
    if (!card && due) { draw(due); due = 0; card = pick(); }
    if (!card) { draw(1); card = pick(); }
    if (!card) { turn = (turn + 1) % n; continue; }
    const hand = hands[turn]!;
    hand.splice(hand.indexOf(card), 1); used.push(top); top = card;
    if (!hand.length) break;
    const r = rankOf(card);
    suit = r === "A" ? bestSuit(hand) : suitOf(card);
    if (r === "7") due += PER_SEVEN;
    turn = (turn + (r === "8" ? 0 : r === "9" ? 2 : 1)) % n;
  }
  return hands.reduce((s, h, i) => s + (i === me ? -worth(h) : worth(h) / (n - 1)), 0);
}
function match(a: Weights, b: Weights, rounds: number, seed: number) {
  let sum = 0, squares = 0, count = 0;
  for (const n of Number(only) ? [Number(only)] : [2, 3, 4]) for (let g = 0; g < rounds; g++) {
    const me = g % n, start = Math.floor(g / n) % n;
    // The same cards for both, so that luck counts less.
    const play = (w: Weights) => round(Array.from({ length: n }, (_, s) => (s === me ? w : b)), me, start, seededRandom(seed + g * 7 + n));
    const x = play(a) - play(b);
    sum += x; squares += x * x; count++;
  }
  return { mean: sum / count, error: Math.sqrt(squares) / count };
}
const random = seededRandom(Number(first));
let best = WEIGHTS, kept = 0, tried = 0;
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end) {
  tried++;
  const next = { ...best };
  for (const key of Object.keys(next) as (keyof Weights)[]) if (random(3) === 0) next[key] += ((random(2001) - 1000) / 1000) * (0.4 + Math.abs(best[key]) * 0.6);
  if (match(next, best, 1500, random(1e9)).mean < 0.12) continue;
  const again = match(next, best, 9000, random(1e9));
  if (again.mean > 2 * again.error) { best = next; kept++; }
}
const final = match(best, WEIGHTS, 20000, 987654);
console.log(`tried ${tried}, kept ${kept}, against the old ones ${final.mean.toFixed(2)} ± ${final.error.toFixed(2)}`, JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, v]) => [k, +v.toFixed(2)]))));
