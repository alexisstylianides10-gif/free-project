// Plays bot levels against each other. Arguments: level, level, games, first seed, seats, target.
import { type BotLevel, seededRandom } from "@cards/core";
import { type Options, biriba } from "../src/index.ts";

const [a = "hard", b = "medium", games = "40", first = "1", seats = "4", target = "3000"] = process.argv.slice(2);
const parsed = biriba.parseOptions({ target: Number(target) });
if (!parsed.ok) throw new Error();
const options: Options = parsed.value;
const wins = { a: 0, b: 0 };
const total = { a: 0, b: 0 };
let hands = 0, actions = 0, turns = 0, slowest = 0, time = 0, closed = 0, took = 0, size = 0;
for (let g = 0; g < Number(games); g++) {
  const random = seededRandom(g + Number(first));
  const side = g % 2;
  let state = biriba.create(options, random, Number(seats));
  while (state.phase !== "gameOver") {
    const seat = biriba.toAct(state);
    const t = performance.now();
    const action = seat === null ? ({ type: "nextHand" } as const) : biriba.botAction(state, seat, (seat % 2 === side ? a : b) as BotLevel, random)!;
    const spent = performance.now() - t;
    slowest = Math.max(slowest, spent);
    time += spent;
    actions++;
    if (action.type === "discard") turns++;
    if (action.type === "take") took++;
    const next = biriba.apply(state, seat ?? 0, action, random);
    if (!next.ok) throw new Error(`${next.code} ${JSON.stringify(action)}`);
    state = next.value;
    size = Math.max(size, JSON.stringify(state).length);
    if (state.deal > 200) throw new Error("endless game");
  }
  wins[state.winner === side ? "a" : "b"]++;
  total.a += state.scores[side as 0 | 1];
  total.b += state.scores[(1 - side) as 0 | 1];
  hands += state.results.length;
  closed += state.results.filter((r) => r.closer !== null).length;
}
const per = (n: number, d: number) => (n / d).toFixed(1);
console.log(`${a} ${wins.a} - ${wins.b} ${b} | points a hand ${per(total.a, hands)} / ${per(total.b, hands)} | hands a game ${per(hands, Number(games))}, turns a hand ${per(turns, hands)}, actions a game ${per(actions, Number(games))}, closed ${per(100 * closed, hands)}%, pile taken in ${per(100 * took, turns)}% | ${per(time, actions)} ms a move, slowest ${slowest.toFixed(0)} ms, state ${size}`);
