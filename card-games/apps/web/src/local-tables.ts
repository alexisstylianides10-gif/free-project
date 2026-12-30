import { type GameModule, REACTIONS, type Reaction, cryptoRandom } from "@cards/core";
import type { Player, Screen, Tables } from "./table.ts";

const person = (name: string, host = false): Player => ({ kind: "person", name, host, here: true });
const PRETEND = ["Maria", "Giorgos"];

/**
 * A table inside the browser, for previews that have no server. The cards are
 * in the page's memory, so this must never be used between real players. At a
 * table for friends, pretend friends arrive and bots move for them.
 */
export function localTables<S extends { version: number }, V, A, O, H, R>(game: GameModule<S, A, V, O, H, R>): Tables<V, A, H, R> {
  return {
    pretend: true,
    resume: () => null,
    invited: () => null,
    address() {},
    look: () => Promise.reject(new Error("noTable")),
    join: () => Promise.reject(new Error("noTable")),
    async open({ bots, options }, name) {
      const parsed = game.parseOptions(options);
      if (!parsed.ok) throw new Error(parsed.code);
      const friends = name !== undefined;
      let state: S | null = null;
      let round = 0;
      let revision = 0;
      let me = 0;
      let players: Player[] = Array.from({ length: game.seats }, (_, i) => (i === 0 ? person(name ?? "", true) : { kind: friends ? "free" : "bot" }));
      let show: ((screen: Screen<V>) => void) | null = null;
      let say: ((seat: number, reaction: Reaction) => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let arrivals: ReturnType<typeof setTimeout>[] = [];

      const next = () => {
        show?.({ seat: me, revision: ++revision, friends, round, level: bots, options, players: [...players], view: state && game.viewFor(state, me) });
        clearTimeout(timer);
        const seat = state && game.toAct(state);
        if (!show || !state || seat === null || seat === me) return;
        timer = setTimeout(() => {
          const move = game.apply(state!, seat, game.botAction(state!, seat, bots, cryptoRandom)!, cryptoRandom);
          if (!move.ok) throw new Error(move.code);
          state = move.value;
          next();
        }, game.pause(state));
      };
      const deal = () => {
        arrivals.forEach(clearTimeout);
        players = players.map((p) => (p.kind === "free" ? { kind: "bot" } : p));
        state = game.create(parsed.value, cryptoRandom);
        round++;
      };
      if (!friends) deal();
      else {
        arrivals = PRETEND.map((friend, i) =>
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
          next();
          return null;
        },
        async sit(seat) {
          if (state) return "alreadyStarted";
          [players[me], players[seat]] = [players[seat]!, players[me]!];
          me = seat;
          next();
          return null;
        },
        async start() {
          if (state && !game.isOver(state)) return "alreadyStarted";
          deal();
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
