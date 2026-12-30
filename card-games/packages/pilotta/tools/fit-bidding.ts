// Works out what each feature of a hand is worth as the bidder, by playing
// many random deals. The result is copied into src/bot/evaluate.ts.
import { seededRandom, shuffle } from "@cards/core";
import { DECK, SUITS, type Seat, type Suit } from "../src/index.ts";
import { playOut } from "../src/bot/simulate.ts";
import { features } from "../src/bot/evaluate.ts";

const random = seededRandom(5);
const rows: number[][] = [];
const ys: number[] = [];
const start = performance.now();
for (let i = 0; i < 12000; i++) {
  const deck = shuffle(DECK, random);
  const hands = [0, 1, 2, 3].map((s) => deck.slice(s * 8, s * 8 + 8));
  const hand = hands[0]!;
  // Only suits somebody might bid.
  const long = (s: Suit) => hand.filter((c) => c[1] === s).length + (hand.includes(`J${s}`) ? 1.5 : 0) + (hand.includes(`9${s}`) ? 1 : 0);
  const trump = [...SUITS].sort((a, b) => long(b) - long(a))[0]!;
  rows.push(features(hand, trump));
  ys.push(playOut(hands, [], [], random(4) as Seat, trump, 0).trickPoints[0]);
}
console.log("ms per hand", (performance.now() - start) / 12000);
const n = rows[0]!.length;
const A = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => rows.reduce((s, r, k) => s + r[i]! * (j < n ? r[j]! : ys[k]!), 0)));
for (let i = 0; i < n; i++) {
  const pivot = A[i]![i]! || 1e-9;
  for (let j = i; j <= n; j++) A[i]![j]! /= pivot;
  for (let k = 0; k < n; k++) if (k !== i) { const f = A[k]![i]!; for (let j = i; j <= n; j++) A[k]![j]! -= f * A[i]![j]!; }
}
const w = A.map((r) => r[n]!);
const errors = rows.map((r, k) => ys[k]! - r.reduce((s, x, i) => s + x * w[i]!, 0));
console.log("weights", w.map((x) => +x.toFixed(1)).join(", "));
console.log("spread", Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length).toFixed(1));
