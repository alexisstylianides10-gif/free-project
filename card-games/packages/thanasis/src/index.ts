import { type BotLevel, type RandomInt, shuffle } from "@cards/core";
import { type BaseState, type Card, type IsWild, JOKER, type Rules, type Split, after, alone, drop, finish, isCard, makeGame, most, promise, rankOf, split, splitter, twoPacks } from "@cards/kit";

export interface Options {
  /** The game ends when someone has this many points. */
  target: 100 | 200;
}
/** Every turn begins with a new card, so there are 11 in the hand. */
export type Action = { type: "discard" | "close"; card: Card };

export interface State extends BaseState<Options> {
  phase: "playing" | "handOver" | "gameOver";
  deck: Card[];
  /** The card turned up after the deal. Every card of its rank is wild. */
  turned: Card;
  /** The card that the player to move has just drawn. */
  drew: Card;
  thrown: { seat: number; card: Card }[];
  closer: number | null;
  /** Hands as they were shown at the end. */
  shown: Split[] | null;
}

export interface View {
  deckLeft: number;
  turned: Card;
  /** The rank that is wild, next to jokers. */
  wild: string;
  drew: Card | null;
  thrown: { seat: number; card: Card }[];
  /** This player's cards at their best. */
  groups: Card[][];
  rest: Card[];
  closer: number | null;
  shown: Split[] | null;
}

const HAND = 10;
export const wildOf = ({ turned }: Pick<State, "turned">): IsWild => (card) => card === JOKER || rankOf(card) === rankOf(turned);

function draw(state: State) {
  const card = state.deck.shift();
  if (!card) return end(state, null);
  state.hands[state.turn]!.push(card);
  state.drew = card;
}

function end(state: State, closer: number | null) {
  const isWild = wildOf(state);
  const shown = state.hands.map((h) => split(h, isWild));
  state.shown = shown;
  state.closer = closer;
  const gains = shown.map((s, seat) => (seat === closer ? 0 : s.cost));
  finish(state, { gains, rows: [{ key: "cost", values: gains }], note: closer === null ? { key: "empty" } : { key: "closed", side: closer } }, (scores) => {
    const best = Math.min(...scores);
    return Math.max(...scores) >= state.options.target && scores.filter((s) => s === best).length === 1;
  });
}

const rules: Rules<State, Action, View, Options> = {
  id: "thanasis",
  seats: [2, 3, 4],
  teamOf: alone,
  lowWins: true,
  options: { target: [100, 200] },
  parse: ({ type, card }) => ((type === "discard" || type === "close") && isCard(card) ? { type, card } : null),

  deal(base, random) {
    const deck = shuffle(twoPacks(4), random);
    // A joker cannot name the wild rank.
    while (deck[0] === JOKER) deck.push(deck.shift()!);
    const turned = deck.shift()!;
    const state: State = {
      ...base, version: 0, phase: "playing", turn: after(base.dealer, base.seats),
      hands: Array.from({ length: base.seats }, () => deck.splice(0, HAND)), deck, turned, drew: turned, thrown: [], closer: null, shown: null,
    };
    draw(state);
    return state;
  },

  legal(state) {
    const hand = state.hands[state.turn]!;
    const best = splitter(hand, wildOf(state));
    const cards = [...new Set(hand)];
    return cards.flatMap((card): Action[] => (best(hand.indexOf(card)).rest.length === 0 ? [{ type: "close", card }, { type: "discard", card }] : [{ type: "discard", card }]));
  },

  perform(state, { type, card }) {
    const seat = state.turn;
    drop(state.hands[seat]!, card);
    state.thrown.push({ seat, card });
    if (type === "close") return end(state, seat);
    state.turn = after(seat, state.seats);
    draw(state);
  },

  hidden: (state, seat) => (state.shown ? [{ cards: state.deck }] : [...state.hands.flatMap((cards, s) => (s === seat ? [] : [{ cards }])), { cards: state.deck }]),

  view(state, seat) {
    const { groups, rest } = split(state.hands[seat]!, wildOf(state));
    return {
      deckLeft: state.deck.length, turned: state.turned, wild: rankOf(state.turned),
      drew: state.turn === seat && state.phase === "playing" ? state.drew : null,
      thrown: state.thrown, groups, rest, closer: state.closer, shown: state.shown,
    };
  },

  simple: (state, random) => think(state, "medium", random),
  think,

  why(state, action) {
    if (action.type === "close") return { key: "close" };
    const hand = state.hands[state.turn]!;
    const { rest } = split(hand, wildOf(state));
    return { key: rest.includes(action.card) ? "useless" : "least", card: action.card };
  },
  step: (state) => state.thrown.length,
  pause: (state) => (state.thrown.length === 0 ? 1500 : 1300),
};

function think(state: State, level: BotLevel, random: RandomInt): Action {
  const hand = state.hands[state.turn]!;
  const isWild = wildOf(state);
  const best = splitter(hand, isWild);
  const cards = [...new Set(hand)];
  const splits = new Map(cards.map((c) => [c, best(hand.indexOf(c))]));
  const close = cards.find((c) => splits.get(c)!.rest.length === 0);
  if (close) return { type: "close", card: close };
  if (level === "easy" && random(100) < 30) {
    const rest = best().rest.filter((c) => !isWild(c));
    if (rest.length > 0) return { type: "discard", card: rest[random(rest.length)]! };
  }
  // Only the hard bot counts which cards have gone, and minds what cards cost.
  const gone = level === "hard" ? [...hand, state.turned, ...state.thrown.map((t) => t.card)] : hand;
  const left = (card: Card) => 2 - gone.filter((c) => c === card).length;
  const worth = (c: Card) => promise(splits.get(c)!, isWild, left, level === "hard" ? 0.8 : 0) - (isWild(c) ? 20 : 0);
  return { type: "discard", card: most(cards, worth) };
}

export const thanasis = makeGame(rules);
