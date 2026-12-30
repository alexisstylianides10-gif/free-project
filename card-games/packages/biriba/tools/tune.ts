// Tries another taste against the one in use, hand by hand. Arguments: JSON of changes to Taste (or width, draws), hands, first seed, seats.
import { type RandomInt, seededRandom } from "@cards/core";
import { SKILLS, compare, plan, standing, think } from "../src/bot/decide.ts";
import { type Action, type State, biriba, botInput, positionIn } from "../src/index.ts";

const [change = "{}", hands = "300", first = "1", seats = "4"] = process.argv.slice(2);
const { width, draws, ...taste } = JSON.parse(change);
const base = SKILLS.hard;
const other = { ...base, width: width ?? base.width, draws: draws ?? base.draws, taste: { ...base.taste, ...taste } };
const parsed = biriba.parseOptions({});
if (!parsed.ok) throw new Error();

function move(state: State, seat: number, skill: typeof base, random: RandomInt): Action {
  const input = botInput(state, seat);
  const mind = think(input, skill);
  const { legal } = input.view;
  if (legal!.phase === "draw") {
    if (!legal!.take) return { type: legal!.draw ? "draw" : "pass" };
    const { take, draw } = compare(mind, random);
    if (take && take.value > (draw ?? standing(mind))) return { type: "take" };
    return { type: draw === null ? "pass" : "draw" };
  }
  const best = plan(mind, positionIn(input.view), random)!;
  return best.lays[0] ? { type: "lay", ...best.lays[0] } : { type: "discard", card: best.discard! };
}
const results: number[] = [];
for (let h = 0; h < Number(hands); h++) {
  let sum = 0;
  // The same deal twice, with the sides changed.
  for (const side of [0, 1]) {
    const random = seededRandom(Number(first) + h);
    let state = biriba.create(parsed.value, random, Number(seats));
    while (state.results.length === 0) {
      const next = biriba.apply(state, state.turn, move(state, state.turn, state.turn % 2 === side ? other : base, random), random);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
    }
    const { sheet } = state.results[0]!;
    sum += sheet[side as 0 | 1].total - sheet[(1 - side) as 0 | 1].total;
  }
  results.push(sum / 2);
}
const mean = results.reduce((a, b) => a + b, 0) / results.length;
const error = Math.sqrt(results.reduce((s, r) => s + (r - mean) ** 2, 0)) / results.length;
console.log(`${mean.toFixed(0).padStart(5)} ± ${error.toFixed(0)}  ${change}`);
