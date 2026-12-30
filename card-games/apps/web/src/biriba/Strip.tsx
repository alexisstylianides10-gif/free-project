import { type Card, type Group, type Suit, bonusOf, isBiriba } from "@cards/biriba";
import { SmallCard, cardName } from "../Card.tsx";
import type { Strings } from "../strings.ts";
import type { Words } from "./words.ts";

interface Props {
  group: Group;
  kozi: Suit | null;
  t: Strings;
  b: Words;
  /** Cards that were just put down. */
  fresh?: readonly Card[];
  /** The picked cards can go here. */
  fits?: boolean;
  advised?: boolean;
  onTap?: (() => void) | undefined;
}

/** A group on the table: the corners of its cards side by side. */
export function Strip({ group, kozi, t, b, fresh = [], fits = false, advised = false, onTap }: Props) {
  const n = group.cards.length;
  const bonus = bonusOf(group, kozi);
  const name = `${group.kind === "run" ? b.runName(t.suits[group.suit], n) : b.setName(n)}: ${group.cards.map((c) => cardName(c, t)).join(", ")}${bonus ? `. ${b.biriba} ${bonus}` : ""}`;
  const left = [...fresh];
  const style = `strip ${isBiriba(group) ? (group.wild === null ? "clean" : "dirty") : ""} ${fits ? "fits" : ""} ${advised ? "advised" : ""}`;
  const inside = (
    <>
      {group.cards.map((card, i) => {
        const at = left.indexOf(card);
        if (at !== -1) left.splice(at, 1);
        return <SmallCard key={i} card={card} t={t} class={`${i === group.wild ? "wild" : ""} ${at === -1 ? "" : "fresh"}`} />;
      })}
      {bonus > 0 && <em aria-hidden="true">{bonus}</em>}
    </>
  );
  return onTap ? (
    <button type="button" class={style} aria-label={name} onClick={onTap}>{inside}</button>
  ) : (
    <span class={style} role="group" aria-label={name}>{inside}</span>
  );
}
