// One side of the first level against one of the second, taking turns to start. Arguments: level, level, seats, games, first seed.
import { type BotLevel, seededRandom } from "@cards/core";
import { teamOf, xeri } from "../src/index.ts";

const [a = "hard", b = "medium", seats = "2", games = "100", first = "1"] = process.argv.slice(2);
let wins = 0, slowest = 0, time = 0, moves = 0, actions = 0, rounds = 0, xeris = 0;
const margins: number[] = [];
for (let g = 0; g < Number(games); g++) {
  const random = seededRandom(g + Number(first));
  const mine = g % 2;
  let state = xeri.create({}, random, Number(seats));
  while (state.phase !== "gameOver") {
    const seat = xeri.toAct(state);
    const t = performance.now();
    const ours = seat !== null && teamOf(seat) === mine;
    const action = seat === null ? ({ type: "nextHand" } as const) : xeri.botAction(state, seat, (ours ? a : b) as BotLevel, random)!;
    const spent = performance.now() - t;
    if (ours) { slowest = Math.max(slowest, spent); time += spent; moves++; }
    actions++;
    const next = xeri.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(next.code);
    state = next.value;
  }
  for (const { sheet } of state.results) {
    rounds++;
    xeris += (sheet[0].xeris + sheet[1].xeris) / 10;
    margins.push(sheet[mine as 0 | 1].total - sheet[mine === 0 ? 1 : 0].total);
  }
  if (state.winner === mine) wins++;
}
const n = Number(games), mean = margins.reduce((x, y) => x + y) / rounds;
const error = Math.sqrt(margins.reduce((s, x) => s + (x - mean) ** 2, 0)) / rounds;
console.log(`${seats} seats, ${a} against ${b}: wins ${((100 * wins) / n).toFixed(0)}%, ${mean.toFixed(1)} ± ${error.toFixed(1)} points a round | ${(rounds / n).toFixed(1)} rounds, ${(actions / n).toFixed(0)} actions a game, ${(xeris / rounds).toFixed(1)} xeris a round | ${(time / moves).toFixed(2)} ms a move, slowest ${slowest.toFixed(0)}`);
