// A bot, or a pair, of the first level against the second, on every seat in turn. Arguments: game, seats, level, level, games, options as JSON.
import { botGame } from "../src/testing.ts";

const [id = "koupes", seats = "4", a = "hard", b = "medium", games = "20", options = "{}"] = process.argv.slice(2);
const found = Object.values(await import(`../../${id}/src/index.ts`)).find((x) => (x as { id?: string })?.id === id) as Parameters<typeof botGame>[0];
const parsed = found.parseOptions(JSON.parse(options));
if (!parsed.ok) throw new Error(parsed.code);
const time = { most: 0, all: 0, moves: 0 };
let wins = 0, hands = 0;
for (let g = 0; g < Number(games); g++) {
  const end = botGame(found, parsed.value, Number(seats), [a, b], g + 1, time);
  wins += end.place === 1 ? 1 : 0;
  hands += end.hands;
}
console.log(`${id} ${seats}: ${a} against ${b} wins ${((100 * wins) / Number(games)).toFixed(0)}% of ${games} | ${(hands / Number(games)).toFixed(1)} hands a game | ${(time.all / time.moves).toFixed(1)} ms a move, slowest ${time.most.toFixed(0)}`);
