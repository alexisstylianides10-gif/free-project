import { SmallCard, type Suit, SuitMark } from "./Card.tsx";
import type { Strings } from "./strings.ts";

/** Text in which {S}, {H}, {D} and {C} become suit marks, and [7S 8S XX] becomes small cards. */
export function Rich({ text, t }: { text: string; t: Strings }) {
  return (
    <>
      {text.split(/(\{[SHDC]\}|\[[^\]]+\])/).map((part, i) => {
        if (i % 2 === 0) return part;
        const inside = part.slice(1, -1);
        if (part[0] === "{") return <SuitMark key={i} suit={inside as Suit} label={t.suits[inside as Suit]} />;
        return <span key={i} class="in-text">{inside.split(" ").map((c, n) => <SmallCard key={n} card={c} t={t} />)}</span>;
      })}
    </>
  );
}
