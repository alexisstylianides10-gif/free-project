import { type Action, type Why, rankOf, suitOf } from "@cards/pilotta";
import type { Strings } from "../strings.ts";

/** "Play the 10 of spades", "Bid 90 {H}" and so on. {H} becomes a suit mark. */
export function moveText(action: Action, t: Strings): string {
  switch (action.type) {
    case "play":
      return `${t.ranks[rankOf(action.card)]} {${suitOf(action.card)}}`;
    case "bid":
      return `${action.points} {${action.trump}}`;
    case "pass":
      return t.pass;
    case "close":
      return t.closed;
    case "reopen":
      return t.reopened;
    case "declare":
      return action.picks.length > 0 ? t.declare : t.dontDeclare;
    case "nextHand":
      return t.nextHand;
  }
}

const inTen = (share: number) => Math.round(share * 10);

/** Turns the facts behind a piece of advice into a sentence. */
export function whyText(why: Why, t: Strings): string {
  const w = t.why;
  switch (why.kind) {
    case "drawTrumps":
      return w.drawTrumps(why.left);
    case "surePoint":
      return why.trumpsLeft > 0 ? w.bestLeft : w.sureWinner;
    case "feedPartner":
      return w.feedPartner(why.points);
    case "takeLast":
      return w.takeLast(why.points);
    case "trumpIn":
      return w.trumpIn(`{${why.led}}`);
    case "throwCheap":
      return w.throwCheap(why.points);
    case "declare":
      return w.declare(why.points);
    case "bid":
    case "raise": {
      const holds = [
        why.kind === "bid" ? w.trumps(why.trumps, `{${why.trump}}`) : null,
        why.jack && why.nine ? w.jackAndNine : why.jack ? w.jack : why.nine ? w.nine : null,
        why.aces > 0 ? w.aces(why.aces) : null,
      ].filter((x) => x !== null);
      return (why.kind === "raise" ? w.raise : "") + (holds.length > 0 ? `${w.youHold(t.list(holds))} ` : "") + w.madeIn(inTen(why.made));
    }
    case "passWeak":
      return w.passWeak(`${why.points} {${why.trump}}`, inTen(why.made));
    case "passPartner":
      return w.passPartner(inTen(why.made));
    case "close":
      return w.close(inTen(1 - why.made));
    case "keepClosed":
      return w.keepClosed(inTen(why.made));
    case "reopen":
      return w.reopen(inTen(why.made));
    default:
      return w[why.kind];
  }
}
