import { type RandomInt, seededRandom } from "@cards/core";
import { type Action, type Card, DECK, type Group, type Options, type State, afterTaking, arrange, biriba, candidates, lay, positionIn, without } from "../src/index.ts";

export const cards = (text: string) => (text ? text.split(" ") : []) as Card[];

export const options = (extra: Partial<Options> = {}): Options => ({ target: 3000, sets: true, ...extra });

/** The only group these cards can make. */
export function group(text: string, low?: number): Group {
  const found = arrange(cards(text), true).filter((g) => low === undefined || g.kind === "set" || g.low === low);
  if (found.length !== 1) throw new Error(`${text} makes ${found.length} groups`);
  return found[0]!;
}

export interface Setup {
  seats?: number;
  hands: string[];
  pile?: string;
  turned?: string;
  groups?: [string[], string[]];
  /** How many cards are left to draw. All others that are unused, if left out. */
  deck?: string;
  extra?: Partial<State>;
}

/** A hand in progress, with seat 0 to draw. Cards that are not named go to the deck and the packets. */
export function position({ seats = 4, hands, pile = "9C", turned = "9C", groups = [[], []], deck, extra = {} }: Setup): State {
  const state = biriba.create(options(), seededRandom(1), seats);
  const made = groups.map((team) => team.map((text) => group(text))) as [Group[], Group[]];
  const used = [...hands.flatMap(cards), ...cards(pile), ...made.flat().flatMap((g) => g.cards), ...(deck === undefined ? [] : cards(deck))];
  const rest = without(DECK, used);
  if (!rest) throw new Error("a card is used too often");
  return {
    ...state,
    hands: hands.map(cards),
    pile: cards(pile),
    turned: turned as Card,
    groups: made,
    packets: [rest.splice(0, 11), rest.splice(0, 11)],
    deck: deck === undefined ? rest : cards(deck),
    turn: 0,
    dealer: seats - 1,
    known: hands.map(() => []),
    ...extra,
  };
}

const never: RandomInt = () => 0;

/** Plays the actions in order for whoever has the turn. Throws if one is refused. */
export function run(state: State, ...actions: Action[]): State {
  for (const action of actions) {
    const next = biriba.apply(state, state.turn, action, never);
    if (!next.ok) throw new Error(`${next.code}: ${JSON.stringify(action)}`);
    state = next.value;
  }
  return state;
}
export const refused = (state: State, action: Action) => {
  const next = biriba.apply(state, state.turn, action, never);
  return next.ok ? null : next.code;
};
export const put = (text: string, to: number | null = null, low?: number): Action => ({ type: "lay", to, cards: cards(text), ...(low === undefined ? {} : { low }) });
export const throws = (card: string): Action => ({ type: "discard", card: card as Card });

/** Every move that should be legal, from what the player sees. */
export function legalActions(state: State): Action[] {
  const view = biriba.viewFor(state, state.turn);
  const { legal } = view;
  if (!legal) return [{ type: "nextHand" }];
  if (legal.phase === "draw") {
    return [
      ...(legal.draw ? [{ type: "draw" } as const] : []),
      ...(legal.take ? [{ type: "take" } as const] : []),
      ...(legal.pass ? [{ type: "pass" } as const] : []),
    ].filter((a) => a.type !== "take" || afterTaking(view));
  }
  const at = positionIn(view);
  return [
    ...candidates(at.hand, at.groups, at.sets).filter((c) => lay(at, c).ok).map((c): Action => ({ type: "lay", ...c })),
    ...(legal.discard ? [...new Set(at.hand)].filter((c) => c !== legal.barred).map((card): Action => ({ type: "discard", card })) : []),
  ];
}

export function playRandomGames(games: number, seats: number, see: (state: State) => void, extra: Partial<Options> = {}) {
  for (let g = 0; g < games; g++) {
    const random = seededRandom(1000 + g);
    let state = biriba.create(options({ target: 1000, ...extra }), random, seats);
    see(state);
    for (let i = 0; state.phase !== "gameOver" && i < 6000; i++) {
      const moves = legalActions(state);
      if (moves.length === 0) throw new Error(`stuck: ${JSON.stringify(state)}`);
      // Mostly put cards down, or random play would never close.
      const lays = moves.filter((m) => m.type === "lay");
      const from = lays.length > 0 && random(5) > 0 ? lays : moves;
      const action = from[random(from.length)]!;
      const next = biriba.apply(state, state.turn, action, random);
      if (!next.ok) throw new Error(`${next.code} ${JSON.stringify(action)}`);
      state = next.value;
      see(state);
    }
  }
}
