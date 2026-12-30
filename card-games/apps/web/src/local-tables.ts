import { type GameModule, cryptoRandom } from "@cards/core";
import type { Screen, Tables } from "./table.ts";

/**
 * A table inside the browser, for previews that have no server. The cards are
 * in the page's memory, so this must never be used between real players.
 */
export function localTables<S extends { version: number }, V, A, O, H, R>(game: GameModule<S, A, V, O, H, R>): Tables<V, A, H, R> {
  return {
    resume: () => null,
    async open({ bots, options }) {
      const parsed = game.parseOptions(options);
      if (!parsed.ok) throw new Error(parsed.code);
      let state = game.create(parsed.value, cryptoRandom);
      let show: ((screen: Screen<V>) => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const next = () => {
        show?.({ seat: 0, seated: 4, bots: [null, bots, bots, bots], view: game.viewFor(state, 0) });
        clearTimeout(timer);
        const seat = game.toAct(state);
        if (!show || seat === null || seat === 0) return;
        timer = setTimeout(() => {
          const move = game.apply(state, seat, game.botAction(state, seat, bots, cryptoRandom)!, cryptoRandom);
          if (!move.ok) throw new Error(move.code);
          state = move.value;
          next();
        }, game.pause(state));
      };

      return {
        watch(onScreen, onLink) {
          show = onScreen;
          onLink("live");
          next();
          return () => {
            show = null;
            clearTimeout(timer);
          };
        },
        async send(version, action) {
          if (version !== state.version) return "outOfDate";
          const move = game.apply(state, 0, action, cryptoRandom);
          if (!move.ok) return move.code;
          state = move.value;
          next();
          return null;
        },
        hint: async () => game.hint(state, 0, cryptoRandom),
        async review(hand) {
          // Lets the page draw between hands.
          await new Promise((resolve) => setTimeout(resolve, 30));
          const review = game.review(state, 0, hand);
          if (!review) throw new Error("noHand");
          return review;
        },
        leave: () => clearTimeout(timer),
      };
    },
  };
}
