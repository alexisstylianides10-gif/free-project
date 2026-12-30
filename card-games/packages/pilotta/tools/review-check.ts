// How many mistakes the review finds in the play of each bot level.
// A good review finds few for hard and many for easy. Arguments: games, first seed.
import { BOT_LEVELS, seededRandom } from "@cards/core";
import { pilotta } from "../src/index.ts";

const [games = "4", first = "1"] = process.argv.slice(2);
const parsed = pilotta.parseOptions({ target: 151 });
if (!parsed.ok) throw new Error();
for (const level of BOT_LEVELS) {
  const kinds: Record<string, number> = {};
  let choices = 0, mistakes = 0, bids = 0, slowest = 0, hands = 0;
  for (let g = 0; g < Number(games); g++) {
    const random = seededRandom(g + Number(first));
    let state = pilotta.create(parsed.value, random, 4);
    while (state.phase !== "gameOver") {
      const seat = pilotta.toAct(state);
      const action = seat === null ? ({ type: "nextHand" } as const) : pilotta.botAction(state, seat, seat === 0 ? level : "medium", random)!;
      const next = pilotta.apply(state, seat ?? 0, action, random);
      if (!next.ok) throw new Error(next.code);
      state = next.value;
    }
    for (let h = 0; h < state.results.length; h++) {
      const t = performance.now();
      const review = pilotta.review(state, 0, h)!;
      slowest = Math.max(slowest, performance.now() - t);
      hands++;
      choices += review.choices;
      mistakes += review.mistakes.length;
      for (const m of review.mistakes) {
        if (m.did.type !== "play") bids++;
        kinds[m.why.kind] = (kinds[m.why.kind] ?? 0) + 1;
      }
    }
  }
  console.log(level, `${hands} hands, ${choices} choices, ${mistakes} mistakes (${(mistakes / hands).toFixed(2)} a hand, ${bids} in the bidding), slowest ${slowest.toFixed(0)} ms`, JSON.stringify(kinds));
}
