// Plays bot levels against each other. Arguments: level, level, games, first seed.
import { type BotLevel, seededRandom } from "@cards/core";
import { pilotta } from "../src/index.ts";

const [a = "hard", b = "medium", games = "100", first = "1"] = process.argv.slice(2);
const parsed = pilotta.parseOptions({ target: 301 });
if (!parsed.ok) throw new Error();
const wins = { a: 0, b: 0 };
const stats: Record<string, number[]> = { a: [0, 0, 0], b: [0, 0, 0] }; // contracts, made, points bid
const closed: Record<string, number[]> = { a: [0, 0], b: [0, 0] }; // tried, won by the closing team
let slowest = 0, passed = 0, hands = 0;
for (let g = 0; g < Number(games); g++) {
  const random = seededRandom(g + Number(first));
  const side = g % 2; // the team that plays as `a`
  let state = pilotta.create(parsed.value, random, 4);
  let deals = 0;
  while (state.phase !== "gameOver") {
    const seat = pilotta.toAct(state);
    let action;
    if (seat === null) action = { type: "nextHand" } as const;
    else {
      const t = performance.now();
      action = pilotta.botAction(state, seat, (seat % 2 === side ? a : b) as BotLevel, random)!;
      slowest = Math.max(slowest, performance.now() - t);
    }
    const next = pilotta.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(`${next.code} ${JSON.stringify(action)}`);
    state = next.value;
    deals = state.deal;
  }
  wins[state.winner === side ? "a" : "b"]++;
  hands += state.results.length;
  passed += deals - state.results.length;
  for (const r of state.results) {
    const s = stats[r.contract.seat % 2 === side ? "a" : "b"]!;
    s[0]!++; s[1]! += r.made ? 1 : 0; s[2]! += r.contract.points;
    if (r.contract.multiplier > 1) {
      const c = closed[r.contract.seat % 2 === side ? "b" : "a"]!;
      c[0]!++; c[1]! += r.made ? 0 : 1;
    }
  }
}
const show = (s: number[]) => `${s[0]} contracts, ${Math.round((100 * s[1]!) / s[0]!)}% made, average ${Math.round(s[2]! / s[0]!)}`;
console.log(`${a} ${wins.a} - ${wins.b} ${b} | ${a}: ${show(stats.a!)} | ${b}: ${show(stats.b!)} | passed out ${passed}/${hands + passed}, closes won ${a} ${closed.a![1]}/${closed.a![0]}, ${b} ${closed.b![1]}/${closed.b![0]} | slowest ${slowest.toFixed(0)} ms`);
