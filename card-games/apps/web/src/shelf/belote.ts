import type { Meld, Play } from "@cards/kit";
import type { Pair } from "./spec.ts";

// Words that Bourloto and Vida share.

export const ORDER = "789JQKTA";
export const TRUMP_ORDER = "78QKTA9J";

export const BELOTE_WHY: Record<string, Pair> = {
  only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
  leadTrump: ["Leading trumps takes the others' trumps away, and then your good cards are safe.", "Τα κόζια βγάζουν τα κόζια των άλλων, κι έτσι τα καλά σου χαρτιά μένουν ασφαλή."],
  leadHigh: ["A strong card that has a good chance of taking the trick.", "Δυνατό χαρτί με καλές πιθανότητες να πάρει την μπάζα."],
  leadLow: ["A card without much worth. Keep the good ones for later.", "Χαρτί χωρίς μεγάλη αξία. Κράτα τα καλά για αργότερα."],
  feed: ["Your partner is taking this trick, so add {n} points to it.", "Την μπάζα την παίρνει το ταίρι σου, άρα βάλε μέσα {n} πόντους."],
  cheap: ["You can't take this trick, so give away nothing.", "Αυτή την μπάζα δεν την παίρνεις, άρα μη χαρίσεις πόντους."],
  average: ["No simple rule here. It did best on average when I tried many hands the others could hold.", "Εδώ δεν υπάρχει απλός κανόνας. Βγήκε το καλύτερο κατά μέσο όρο όταν δοκίμασα πολλά χέρια που μπορεί να έχουν οι άλλοι."],
  ruff: ["You have none of the suit that was led, so a trump takes it.", "Δεν έχεις το φύλλο που βγήκε, άρα κόβεις με κόζι."],
  takeLast: ["You play last, and this card takes the trick for sure.", "Παίζεις στο τέλος, και με αυτό παίρνεις σίγουρα την μπάζα."],
  win: ["With this card you are ahead in the trick.", "Με αυτό το χαρτί περνάς μπροστά στην μπάζα."],
};

/** Runs and fours that a player shows during the first trick. */
export const showMelds = (view: { melds: Meld[][]; tricksWon: number[]; trick: Play[]; phase: string }, seat: number): Pair | null => {
  const melds = view.melds[seat] ?? [];
  if (view.phase !== "playing" || melds.length === 0 || view.tricksWon.some((n) => n > 0)) return null;
  const text = melds.map((m) => `[${m.cards.join(" ")}]`).join(" ");
  return [text, text];
};
