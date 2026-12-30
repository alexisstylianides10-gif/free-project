import type { Strings } from "./strings.ts";

export type Suit = "S" | "H" | "D" | "C";
export type Rank = "A" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "T" | "J" | "Q" | "K";
export const JOKER = "XX";

// Every game writes a card as rank then suit, and a joker as XX.
const rankOf = (card: string) => card[0] as Rank;
const suitOf = (card: string) => card[1] as Suit;

const SUIT_PATHS: Record<Suit, string> = {
  H: "M12 21.5C5 15.4 1.8 11.7 1.8 7.8 1.8 4.9 4 3 6.6 3 9 3 11 4.4 12 6.7 13 4.4 15 3 17.4 3 20 3 22.2 4.9 22.2 7.8 22.2 11.7 19 15.4 12 21.5Z",
  D: "M12 1.2C14 5.4 16.8 9 20.4 12 16.8 15 14 18.6 12 22.8 10 18.6 7.2 15 3.6 12 7.2 9 10 5.4 12 1.2Z",
  S: "M12 1.5C17 7 22.2 10.4 22.2 14.6 22.2 17.4 20 19.2 17.7 19.2 15.8 19.2 14.2 18.2 13.2 16.5 13.3 19.2 14 21.2 15.6 22.6H8.4C10 21.2 10.7 19.2 10.8 16.5 9.8 18.2 8.2 19.2 6.3 19.2 4 19.2 1.8 17.4 1.8 14.6 1.8 10.4 7 7 12 1.5Z",
  C: "M12 1.6a4.9 4.9 0 0 1 4.3 7.2 4.9 4.9 0 1 1-2.9 8.5c.2 2.2.8 4 2.2 5.3H8.4c1.4-1.3 2-3.1 2.2-5.3a4.9 4.9 0 1 1-2.9-8.5A4.9 4.9 0 0 1 12 1.6Z",
};

export const isRed = (suit: Suit) => suit === "H" || suit === "D";

export function SuitMark({ suit, label }: { suit: Suit; label?: string }) {
  return (
    <svg class={`suit ${isRed(suit) ? "red" : "black"}`} viewBox="0 0 24 24" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <path d={SUIT_PATHS[suit]} />
    </svg>
  );
}

/** King, queen and jack in village dress, drawn from simple shapes. */
function Portrait({ rank }: { rank: "K" | "Q" | "J" }) {
  return (
    <svg class="portrait" viewBox="0 0 60 66" aria-hidden="true">
      <path class="ink" d="M4 66c1-13 9-19 26-19s25 6 26 19Z" />
      {rank === "K" && (
        <>
          <path class="lemon" d="M22 47h16l-8 14Z" />
          <circle class="skin" cx="30" cy="31" r="13" />
          <path class="ink" d="M17 32c2 12 6 18 13 18s11-6 13-18c-3 4-6 5-8 4-3-2-7-2-10 0-2 1-5 0-8-4Z" />
          <path class="skin" d="M26 40c2 2 6 2 8 0Z" />
          <path class="lemon" d="M15 22 13 7l9 7 8-10 8 10 9-7-2 15Z" />
          <path class="line" d="M24 29h.1M36 29h.1" />
        </>
      )}
      {rank === "Q" && (
        <>
          <path class="tint" d="M30 8c-14 0-18 11-18 23 0 9-3 14-6 18 7 3 12 2 15-1h18c3 3 8 4 15 1-3-4-6-9-6-18C48 19 44 8 30 8Z" />
          <circle class="skin" cx="30" cy="31" r="12" />
          <path class="ink" d="M18 29c1-9 6-12 12-12s11 3 12 12c-4-3-8-6-12-9-4 3-8 6-12 9Z" />
          <path class="line" d="M25 32h.1M35 32h.1" />
          <path class="line mouth" d="M27.500 38c1.600 1.300 3.400 1.300 5 0" />
          <circle class="lemon" cx="42" cy="16" r="4" />
          <path class="foam" d="M22 50c3 4 13 4 16 0l3 4c-5 5-17 5-22 0Z" />
        </>
      )}
      {rank === "J" && (
        <>
          <path class="foam" d="M24 46h12l-2 12h-8Z" />
          <circle class="skin" cx="30" cy="32" r="12" />
          <path class="tint" d="M17 26c0-12 4-17 13-17s13 5 13 17c-8-3-18-3-26 0Z" />
          <path class="tint" d="M42 12c7 2 8 9 6 15l-4-2Z" />
          <path class="ink" d="M23 38c3-2.500 5-2 7-.5 2-1.500 4-2 7 .5-3 1.500-5 1.500-7 .4-2 1.100-4 1.100-7-.4Z" />
          <path class="line" d="M25 32h.1M35 32h.1" />
          <path class="tint" d="M10 52l8 14H6ZM50 52l-8 14h12Z" />
        </>
      )}
    </svg>
  );
}

export const cardName = (card: string, t: Strings) => (card === JOKER ? t.joker : t.card(t.ranks[rankOf(card)], t.suits[suitOf(card)]));

/** A jester's cap with three bells. */
function JokerMark() {
  return (
    <svg class="joker-mark" viewBox="0 0 60 54" aria-hidden="true">
      <path class="sea" d="M10 44C8 28 4 20 2 14c8 0 14 4 18 10L30 4l10 20c4-6 10-10 18-10-2 6-6 14-8 30Z" />
      <path class="lemon" d="M20 24 30 4l10 20-10 20Z" />
      <path class="ink" d="M9 44h42v7H9Z" />
      <circle class="lemon" cx="3" cy="13" r="4" /><circle class="tint" cx="30" cy="5" r="4.500" /><circle class="lemon" cx="57" cy="13" r="4" />
    </svg>
  );
}

/** Just the corner of a card, for groups on the table and cards named in a text. */
export function SmallCard({ card, t, class: style = "" }: { card: string; t: Strings; class?: string }) {
  const joker = card === JOKER;
  return (
    <b class={`small-card ${joker ? "joker" : isRed(suitOf(card)) ? "red" : "black"} ${style}`} role="img" aria-label={cardName(card, t)}>
      {joker ? <JokerMark /> : <>{rankOf(card) === "T" ? "10" : rankOf(card)}<SuitMark suit={suitOf(card)} /></>}
    </b>
  );
}

export function CardFace({ card }: { card: string }) {
  if (card === JOKER) {
    return (
      <span class="face joker" aria-hidden="true">
        <span class="index"><b>★</b></span>
        <JokerMark />
      </span>
    );
  }
  const rank = rankOf(card);
  const suit = suitOf(card);
  return (
    <span class={`face ${isRed(suit) ? "red" : "black"}`} aria-hidden="true">
      <span class="index">
        <b>{rank === "T" ? "10" : rank}</b>
        <SuitMark suit={suit} />
      </span>
      {rank === "K" || rank === "Q" || rank === "J" ? (
        <Portrait rank={rank} />
      ) : (
        <span class={rank === "A" ? "pip ace" : "pip"}>
          <SuitMark suit={suit} />
        </span>
      )}
    </span>
  );
}
