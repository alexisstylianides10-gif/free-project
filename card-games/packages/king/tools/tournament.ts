// One player of the first level against three of the second, on every seat in turn. Arguments: level, level, games, first seed.
import { type BotLevel, seededRandom } from "@cards/core";
import { HANDS, king } from "../src/index.ts";

const [a = "hard", b = "medium", games = "40", first = "1"] = process.argv.slice(2);
let score = 0, wins = 0, slowest = 0, time = 0, moves = 0, actions = 0;
const squares: number[] = [];
const kinds = new Map<string, number>();
for (let g = 0; g < Number(games); g++) {
  const random = seededRandom(g + Number(first));
  const me = g % 4;
  let state = king.create({}, random, 4);
  while (state.phase !== "gameOver") {
    const seat = king.toAct(state);
    const t = performance.now();
    const action = seat === null ? ({ type: "nextHand" } as const) : king.botAction(state, seat, (seat === me ? a : b) as BotLevel, random)!;
    const spent = performance.now() - t;
    if (seat === me) { slowest = Math.max(slowest, spent); time += spent; moves++; }
    actions++;
    const next = king.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  score += state.scores[me]!;
  squares.push(state.scores[me]!);
  wins += king.outcome(state)!.places[me] === 1 ? 1 : 0;
  state.results.forEach((r, i) => kinds.set(HANDS[i]!, (kinds.get(HANDS[i]!) ?? 0) + r.points[me]! / Number(games)));
}
const n = Number(games), mean = score / n;
const error = Math.sqrt(squares.reduce((s, x) => s + (x - mean) ** 2, 0)) / n;
console.log(`${a} against three ${b}: ${mean.toFixed(0)} ± ${error.toFixed(0)} points a game, wins ${((100 * wins) / n).toFixed(0)}% (25% is even) | ${(time / moves).toFixed(1)} ms a move, slowest ${slowest.toFixed(0)}, actions ${(actions / n).toFixed(0)} | ${[...kinds].map(([k, v]) => `${k} ${v.toFixed(0)}`).join(" ")}`);
