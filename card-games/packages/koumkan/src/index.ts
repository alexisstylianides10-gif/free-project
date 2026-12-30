import { type BotLevel, type RandomInt, shuffle } from "@cards/core";
import { type BaseState, type Card, type Group, JOKER, type Rules, allGroups, alone, after, arrange, cardList, costIn, costOf, drop, finish, isCard, makeGame, most, onlyJokers, promise, split, splitter, twoPacks } from "@cards/kit";

export interface Options {
  /** The game ends when someone has this many points. */
  target: 100 | 200;
}
export type Action =
  | { type: "draw" | "pick" }
  | { type: "lay"; cards: Card[] }
  | { type: "add"; card: Card; to: number }
  | { type: "discard"; card: Card };

export interface Laid extends Group {
  seat: number;
}

export interface State extends BaseState<Options> {
  phase: "drawing" | "playing" | "handOver" | "gameOver";
  deck: Card[];
  /** The last one lies on top. */
  pile: Card[];
  groups: Laid[];
  /** The card that was taken from the pile in this turn, which may not go back at once. */
  picked: Card | null;
  /** The card that came last into the hand of the player to move. */
  drew: Card | null;
  /** The pile has been shuffled and turned over once. */
  turnedOver: boolean;
  turns: number;
  /** Cards that a seat took openly. */
  shown: Card[][];
  closer: number | null;
}

export interface View {
  deckLeft: number;
  pile: Card[];
  groups: Laid[];
  drew: Card | null;
  picked: Card | null;
  /** This player has a group on the table, so may add to any group. */
  open: boolean;
  /** This player's cards at their best. */
  best: Card[][];
  rest: Card[];
  closer: number | null;
  /** What everybody had left, once the hand is over. */
  left: Card[][] | null;
}

const HAND = 10;
const isOpen = (state: State, seat: number) => state.groups.some((g) => g.seat === seat);

function end(state: State, closer: number | null) {
  state.closer = closer;
  const gains = state.hands.map(costIn);
  finish(state, { gains, rows: [{ key: "cost", values: gains }], note: closer === null ? { key: "empty" } : { key: "closed", side: closer } }, (scores) => {
    const best = Math.min(...scores);
    return Math.max(...scores) >= state.options.target && scores.filter((s) => s === best).length === 1;
  });
}

const rules: Rules<State, Action, View, Options> = {
  id: "koumkan",
  seats: [2, 3, 4],
  teamOf: alone,
  lowWins: true,
  options: { target: [100, 200] },
  parse: ({ type, card, cards, to }) => {
    if (type === "draw" || type === "pick") return { type };
    if (type === "lay") {
      const list = cardList(cards);
      return list && { type, cards: list };
    }
    if (!isCard(card)) return null;
    if (type === "add" && typeof to === "number") return { type, card, to };
    return type === "discard" ? { type, card } : null;
  },

  deal(base, random) {
    const deck = shuffle(twoPacks(2), random);
    return {
      ...base, version: 0, phase: "drawing", turn: after(base.dealer, base.seats),
      hands: Array.from({ length: base.seats }, () => deck.splice(0, HAND)), pile: [deck.shift()!], deck,
      groups: [], picked: null, drew: null, turnedOver: false, turns: 0, shown: Array.from({ length: base.seats }, () => []), closer: null,
    };
  },

  legal(state) {
    if (state.phase === "drawing") return [{ type: "draw" }, { type: "pick" }];
    const hand = state.hands[state.turn]!;
    const cards = [...new Set(hand)];
    const moves: Action[] = allGroups(hand).map((g) => ({ type: "lay", cards: g }));
    if (isOpen(state, state.turn)) state.groups.forEach((g, to) => cards.forEach((card) => arrange([...g.cards, card]) && moves.push({ type: "add", card, to })));
    // With nothing else in the hand, the card from the pile may go back after all.
    const free = cards.filter((c) => c !== state.picked);
    return [...moves, ...(free.length > 0 ? free : cards).map((card): Action => ({ type: "discard", card }))];
  },

  perform(state, action, random) {
    const seat = state.turn;
    const hand = state.hands[seat]!;
    if (action.type === "draw" || action.type === "pick") {
      const card = action.type === "draw" ? state.deck.shift()! : state.pile.pop()!;
      hand.push(card);
      state.drew = card;
      state.picked = action.type === "pick" ? card : null;
      if (state.picked) state.shown[seat]!.push(card);
      state.phase = "playing";
      return;
    }
    const away = "cards" in action ? [...action.cards] : [(action as { card: Card }).card];
    for (const card of away) {
      drop(hand, card);
      drop(state.shown[seat]!, card);
    }
    if (action.type === "lay") state.groups.push({ ...arrange(action.cards)!, seat });
    if (action.type === "add") state.groups[action.to] = { ...arrange([...state.groups[action.to]!.cards, action.card])!, seat: state.groups[action.to]!.seat };
    if (action.type === "discard") state.pile.push(action.card);
    if (hand.length === 0) return end(state, seat);
    if (action.type !== "discard") return;
    state.turn = after(seat, state.seats);
    state.turns++;
    state.drew = state.picked = null;
    state.phase = "drawing";
    if (state.deck.length > 0) return;
    if (state.turnedOver) return end(state, null);
    state.turnedOver = true;
    state.deck = shuffle(state.pile.splice(0, state.pile.length - 1), random);
  },

  hidden: (state, seat) => (state.closer !== null || state.phase === "handOver" || state.phase === "gameOver" ? [{ cards: state.deck }] : [...state.hands.flatMap((cards, s) => (s === seat ? [] : [{ cards, known: state.shown[s]! }])), { cards: state.deck }]),

  view(state, seat) {
    const { groups, rest } = split(state.hands[seat]!);
    const over = state.phase === "handOver" || state.phase === "gameOver";
    const mine = state.turn === seat && state.phase === "playing";
    return {
      deckLeft: state.deck.length, pile: state.pile, groups: state.groups, drew: mine ? state.drew : null, picked: mine ? state.picked : null,
      open: isOpen(state, seat), best: groups, rest, closer: state.closer, left: over ? state.hands : null,
    };
  },

  simple: (state, random) => think(state, "medium", random),
  think,

  why(state, action) {
    switch (action.type) {
      case "draw":
        return { key: "draw" };
      case "pick":
        return { key: "pick", card: state.pile.at(-1)! };
      case "lay":
        return { key: action.cards.length === state.hands[state.turn]!.length ? "out" : "lay", n: costIn(action.cards) };
      case "add":
        return { key: "add", n: costOf(action.card), card: action.card };
      case "discard":
        return { key: split(state.hands[state.turn]!).rest.includes(action.card) ? "useless" : "least", card: action.card };
    }
  },
  step: (state) => state.turns,
  pause: (state) => (state.phase === "playing" ? 900 : 1300),
};

function think(state: State, level: BotLevel, random: RandomInt): Action {
  const seat = state.turn;
  const hand = state.hands[seat]!;
  // Only the hard bot counts which cards have gone, and minds what cards cost.
  const gone = level === "hard" ? [...hand, ...state.pile, ...state.groups.flatMap((g) => g.cards)] : hand;
  const left = (card: Card) => Math.max(0, 2 - gone.filter((c) => c === card).length);
  const slip = level === "easy" && random(100) < 30;

  /** The best that can be kept after throwing a card. */
  const keep = (cards: readonly Card[], not: Card | null) => {
    const best = splitter(cards);
    const free = [...new Set(cards)].filter((c) => c !== not);
    const from = free.length > 0 ? free : cards;
    const worth = (c: Card) => promise(best(cards.indexOf(c)), onlyJokers, left, level === "hard" ? 0.6 : 0) - (c === JOKER ? 30 : 0) - (level === "hard" && helps(c) ? 3 : 0);
    const card = most(from, worth);
    return { card, worth: worth(card) };
  };
  /** The next player could put it on a group, or has taken cards like it. */
  const next = after(seat, state.seats);
  const helps = (card: Card) =>
    (isOpen(state, next) && state.groups.some((g) => arrange([...g.cards, card]))) || state.shown[next]!.some((c) => c[0] === card[0] || (c[1] === card[1] && Math.abs(costOf(c) - costOf(card)) <= 1));

  if (state.phase === "drawing") {
    const top = state.pile.at(-1)!;
    if (slip) return { type: "draw" };
    if (isOpen(state, seat) && state.groups.some((g) => arrange([...g.cards, top])) && level !== "easy") return { type: "draw" };
    const now = split(hand);
    const then = split([...hand, top]);
    const grouped = (s: typeof now) => s.groups.flat().length;
    const better = grouped(then) > grouped(now) + 1 || (level === "hard" && grouped(then) > grouped(now) && keep([...hand, top], top).worth > promise(now, onlyJokers, left) + 6);
    return { type: top === JOKER || better ? "pick" : "draw" };
  }
  const { groups } = split(hand);
  const open = isOpen(state, seat);
  if (groups.length > 0 && !slip) return { type: "lay", cards: [...groups[0]!].sort() };
  if (open) {
    const add = rules.legal(state).filter((m) => m.type === "add");
    if (add.length > 0) return most(add, (m) => costOf(m.card));
  }
  if (slip) {
    const rest = hand.filter((c) => c !== JOKER && c !== state.picked);
    if (rest.length > 0) return { type: "discard", card: rest[random(rest.length)]! };
  }
  return { type: "discard", card: keep(hand, state.picked).card };
}

export const koumkan = makeGame(rules);
