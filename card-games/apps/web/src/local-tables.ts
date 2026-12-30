import { type GameModule, REACTIONS, type Reaction, cryptoRandom } from "@cards/core";
import { newcomer, rateGame, shown } from "@cards/rating";
import type { Player, Ranked, Screen, Tables } from "./table.ts";

type AnyGame = GameModule<{ version: number }, unknown, unknown, unknown>;

const person = (name: string, host = false): Player => ({ kind: "person", name, host, here: true, asleep: false });
const PRETEND = ["Maria", "Giorgos", "Eleni"];

/**
 * A table inside the browser, for previews that have no server. The cards are
 * in the page's memory, so this must never be used between real players. At a
 * table for friends, pretend friends arrive and bots move for them.
 */
export function localTables(games: ReadonlyMap<string, AnyGame>): Tables {
  return {
    pretend: true,
    resume: () => null,
    invited: () => null,
    address() {},
    look: () => Promise.reject(new Error("noTable")),
    join: () => Promise.reject(new Error("noTable")),
    async open({ game: id, bots, options: wanted, clock: seconds = 0, seats, ranked = false }, name) {
      const options = ranked ? {} : wanted;
      const clock = ranked ? 30 : seconds;
      const game = games.get(id)!;
      const count = seats ?? game.seats[0]!;
      const parsed = game.parseOptions(options);
      if (!parsed.ok) throw new Error(parsed.code);
      const friends = name !== undefined;
      let state: { version: number } | null = null;
      let missed = 0;
      /** The turn the clock runs for, and when it is up. */
      let timed = { turn: "", until: 0 };
      let round = 0;
      let revision = 0;
      let me = 0;
      let ratings = Array.from({ length: count }, (_, i) => ({ ...newcomer(Date.now()), rating: [1500, 1560, 1440, 1520][i]! }));
      let changes: Ranked["changes"] = null;
      let players: Player[] = Array.from({ length: count }, (_, i) => (i === 0 ? person(name ?? "", true) : { kind: friends ? "free" : "bot" }));
      let show: ((screen: Screen<unknown>) => void) | null = null;
      let say: ((seat: number, reaction: Reaction) => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let arrivals: ReturnType<typeof setTimeout>[] = [];

      const next = () => {
        const seat = state && game.toAct(state);
        // As on the server: after two missed turns nobody waits any more.
        const asleep = missed >= 2;
        const turn = state ? `${round}.${game.turnId(state)}` : "";
        if (turn !== timed.turn && state) timed = { turn, until: Date.now() + game.pause(state) + clock * 1000 };
        const left = friends && clock && seat === me && !asleep ? Math.max(0, timed.until - Date.now()) : null;
        const teams = players.map((_, i) => game.teamOf(i, count));
        const outcome = state && game.outcome(state);
        if (ranked && outcome && !changes) {
          const after = rateGame(ratings, teams, outcome.places, players.map(() => false));
          changes = players.map((p, i) => ({ name: p.kind === "person" ? p.name : "", before: Math.round(ratings[i]!.rating), after: Math.round(after[i]!.rating), provisional: true }));
          ratings = after;
        }
        players[me] = { ...(players[me] as Extract<Player, { kind: "person" }>), asleep };
        show?.({
          game: id, seat: me, revision: ++revision, friends, round, level: bots, options, players: players.map((p, i) => (ranked && p.kind === "person" ? { ...p, rating: shown(ratings[i]!, Date.now()) } : p)),
          teams,
          moveClock: clock,
          clock: left === null ? null : { left, of: clock * 1000 },
          outcome,
          ranked: ranked ? { off: null, walkover: false, changes } : null,
          wins: null,
          view: state && game.viewFor(state, me),
        });
        clearTimeout(timer);
        if (!show || !state || seat === null || (seat === me && left === null && !asleep)) return;
        timer = setTimeout(() => {
          const before = game.turnId(state!);
          const move = game.apply(state!, seat, game.botAction(state!, seat, bots, cryptoRandom)!, cryptoRandom);
          if (!move.ok) throw new Error(move.code);
          state = move.value;
          if (seat === me && game.turnId(state) !== before) missed++;
          next();
        }, Math.max(left ?? 0, game.pause(state)));
      };
      const deal = () => {
        arrivals.forEach(clearTimeout);
        players = players.map((p) => (p.kind === "free" ? { kind: "bot" } : p));
        state = game.create(parsed.value, cryptoRandom, count);
        changes = null;
        round++;
      };
      if (!friends) deal();
      else {
        // A ranked game needs everyone. Otherwise a seat stays free, to show how bots fill it.
        arrivals = PRETEND.slice(0, ranked ? count - 1 : 2).map((friend, i) =>
          setTimeout(() => {
            players[players.findIndex((p) => p.kind === "free")] = person(friend);
            next();
          }, 2500 * (i + 1)),
        );
      }

      return {
        id: `preview${cryptoRandom(1e9)}`,
        invite: friends ? "https://example.com/t/PREVIEW" : null,
        watch(onScreen, onLink, onReaction) {
          show = onScreen;
          say = onReaction;
          onLink("live");
          next();
          return () => {
            show = null;
            say = null;
            clearTimeout(timer);
          };
        },
        async send(version, action) {
          if (version !== state?.version) return "outOfDate";
          const move = game.apply(state, me, action, cryptoRandom);
          if (!move.ok) return move.code;
          state = move.value;
          missed = 0;
          next();
          return null;
        },
        async sit(seat) {
          if (state) return "alreadyStarted";
          [players[me], players[seat]] = [players[seat]!, players[me]!];
          [ratings[me], ratings[seat]] = [ratings[seat]!, ratings[me]!];
          me = seat;
          next();
          return null;
        },
        async start() {
          if (state && !game.outcome(state)) return "alreadyStarted";
          deal();
          next();
          return null;
        },
        async remove(seat) {
          players[seat] = { kind: "free" };
          next();
          return null;
        },
        async back() {
          missed = 0;
          next();
          return null;
        },
        react(reaction) {
          say?.(me, reaction);
          const friend = players.findIndex((p, i) => i !== me && p.kind === "person");
          if (friend !== -1) setTimeout(() => say?.(friend, REACTIONS[cryptoRandom(REACTIONS.length)]!), 900);
        },
        hint: async () => state && game.hint(state, me, cryptoRandom),
        async review(wanted, hand) {
          // Lets the page draw between hands.
          await new Promise((resolve) => setTimeout(resolve, 30));
          const review = state && wanted === round ? game.review(state, me, hand) : null;
          if (!review) throw new Error("noHand");
          return review;
        },
        leave() {
          clearTimeout(timer);
          arrivals.forEach(clearTimeout);
        },
      };
    },
  };
}
