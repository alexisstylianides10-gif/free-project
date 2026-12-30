// One player of the first level against others of the second. Arguments: level, level, seats, games, first seed.
import { type BotLevel, seededRandom } from "@cards/core";
import { agonia } from "../src/index.ts";

const [a = "hard", b = "medium", seats = "2", games = "100", first = "1"] = process.argv.slice(2);
const n = Number(games), size = Number(seats);
let wins = 0, slowest = 0, time = 0, moves = 0, actions = 0, rounds = 0, blocked = 0, biggest = 0;
const margins: number[] = [];
for (let g = 0; g < n; g++) {
  const random = seededRandom(g + Number(first));
  const mine = g % size;
  let state = agonia.create({}, random, size);
  while (state.phase !== "gameOver") {
    const seat = agonia.toAct(state);
    const t = performance.now();
    const action = seat === null ? ({ type: "nextHand" } as const) : agonia.botAction(state, seat, (seat === mine ? a : b) as BotLevel, random)!;
    const spent = performance.now() - t;
    if (seat === mine) { slowest = Math.max(slowest, spent); time += spent; moves++; }
    actions++;
    const next = agonia.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
    biggest = Math.max(biggest, ...state.hands.map((h) => h.length));
  }
  for (const { points, out } of state.results) {
    rounds++;
    if (out === null) blocked++;
    margins.push((points.reduce((x, y) => x + y) - points[mine]!) / (size - 1) - points[mine]!);
  }
  if (state.winner === mine) wins++;
}
const mean = margins.reduce((x, y) => x + y) / rounds;
const error = Math.sqrt(margins.reduce((s, x) => s + (x - mean) ** 2, 0)) / rounds;
console.log(`${size} seats, ${a} against ${b}: wins ${((100 * wins) / n).toFixed(0)}% (chance ${(100 / size).toFixed(0)}%), ${mean.toFixed(1)} ± ${error.toFixed(1)} points a round | ${(rounds / n).toFixed(1)} rounds, ${(actions / n).toFixed(0)} actions a game, ${blocked} blocked, biggest hand ${biggest} | ${(time / moves).toFixed(2)} ms a move, slowest ${slowest.toFixed(0)}`);
