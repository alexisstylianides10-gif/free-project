import { type Action, TIMES, type View as Extra, counting, round } from "@cards/vida";
import { beloteHeight, beloteLegal, winnerOf } from "@cards/kit";
import { BELOTE_WHY, ORDER, TRUMP_ORDER, showMelds } from "./belote.ts";
import { type Pair, type Spec, type View, both, bySuit, pointsWord } from "./spec.ts";
import { cards, choose, howMany, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const table = (text: string) => cards(text).map((card, seat) => ({ seat, card }));
/** What each answer is called. RULES-VIDA.md section 4. */
const CALLS: Pair[] = [["Vida!", "Βίδα!"], ["Kontra!", "Κόντρα!"], ["Third!", "Τρίτη!"], ["Fourth!", "Τέταρτη!"]];

export const vida: Spec<V, Action> = {
  id: "vida",
  title: ["Vida", "Βίδα"],
  asked: "βίδα",
  tagline: ["Bid high, and say “vida” if you don't believe the others.", "Αγόρασε ψηλά, και αν δεν πιστεύεις τους άλλους, πες «βίδα»."],
  hero: ["9D", "JD", "AS", "TS"],
  seats: [4],
  pairs: true,
  option: { key: "target", label: ["Play to", "Μέχρι τους"], values: [[1000, both(1000)], [2000, both(2000)], [3550, both(3550)]] },
  counts: [
    [["A bid you keep", "Η αγορά, αν βγει"], ["The bid, and what you took", "Η αγορά και όσα πήρατε"]],
    [["A bid you lose", "Η αγορά, αν χαθεί"], ["The others get the bid and 160", "Οι άλλοι παίρνουν την αγορά και 160"]],
    [["Vida, kontra, third, fourth", "Βίδα, κόντρα, τρίτη, τέταρτη"], ["The bid counts 2, 4, 6 or 8 times", "Η αγορά μετράει 2, 4, 6 ή 8 φορές"]],
    [["The jack and the 9 of trumps", "Ο βαλές και το 9 στα κόζια"], ["20 and 14 points", "20 και 14 πόντοι"]],
    [["Runs of 3, 4 and 5 cards", "Τρία, τέσσερα και πέντε στη σειρά"], ["20, 50 and 100 points", "20, 50 και 100 πόντοι"]],
    [["Four jacks, four nines", "Τέσσερις βαλέδες, τέσσερα 9"], ["200 and 150 points", "200 και 150 πόντοι"]],
    [["Four aces, 10s, kings or queens", "Τέσσερις άσοι, 10, ρηγάδες ή ντάμες"], ["100 points", "100 πόντοι"]],
    [["All eight tricks", "Όλες οι μπάζες"], ["250 points", "250 πόντοι"]],
  ],
  about(v) {
    if (!v.bid) return v.thrownIn ? ["Everyone passed: new cards", "Πάσο όλοι: νέα χαρτιά"] : ["Nobody has bid yet", "Δεν αγόρασε κανείς ακόμη"];
    const us = v.bid.seat % 2 === v.seat % 2;
    const times = v.vida > 0 ? ` ×${TIMES[v.vida]}` : "";
    return [`${us ? "We" : "They"} bid ${v.bid.points} {${v.bid.suit}}${times}`, `${us ? "Εμείς" : "Αυτοί"}: ${v.bid.points} {${v.bid.suit}}${times}`];
  },
  note: (v, s) => (v.phase === "bidding" ? both("–") : pointsWord(v.points[s]!)),
  says(v, seat) {
    if (v.phase !== "bidding") return v.pair === seat && v.tricksWon.reduce((a, b) => a + b, 0) < 7 && v.trick.some((p) => p.seat === seat && "KQ".includes(p.card[0]!) && p.card[1] === v.trump) ? ["Bourlot!", "Μπουρλότ!"] : showMelds(v, seat);
    const last = v.calls.findLast((c) => c.seat === seat)?.call;
    if (!last) return null;
    if (last === "pass") return ["Pass", "Πάσο"];
    if (last === "vida") return CALLS[Math.min(3, Math.max(0, v.vida - 1))]!;
    return both(`${last.points} {${last.suit}}`);
  },
  ask: (v) => (v.phase === "bidding" ? ["Your turn to bid", "Σειρά σου να μιλήσεις"] : null),
  news: (v) => (v.phase === "playing" && v.bid ? { id: `${v.deal} play`, title: both(`${v.bid.points} {${v.bid.suit}}${v.vida > 0 ? ` ×${TIMES[v.vida]}` : ""}`), seat: v.bid.seat } : v.phase === "bidding" && v.vida > 0 ? { id: `${v.deal} vida ${v.vida}`, title: CALLS[v.vida - 1]!, seat: v.calls.at(-1)!.seat } : null),
  move: (a, v) => (a.type === "pass" ? ["Pass", "Πάσο"] : a.type === "vida" ? CALLS[v.vida]! : a.type === "bid" ? [`Bid ${a.points} {${a.suit}}`, `Αγορά ${a.points} {${a.suit}}`] : [`Play [${a.card}]`, `Παίξε [${a.card}]`]),
  loud: (a) => a.type === "vida",
  bid: (a) => (a.type === "bid" ? { level: a.points, suit: a.suit } : null),
  why: {
    ...BELOTE_WHY,
    pass: ["You don't have enough to go higher. A bid you can't keep gives everything to the others.", "Δεν έχεις αρκετά για να ανέβεις. Αγορά που δεν βγαίνει τα δίνει όλα στους άλλους."],
    passPartner: ["Your partner has the bid. Leave it there.", "Η αγορά είναι του ταιριού σου. Άφησέ την εκεί."],
    bid: ["You hold {n} cards of {suit} and good cards beside them. That is worth this bid.", "Έχεις {n} χαρτιά {suit} και καλά χαρτιά δίπλα τους. Αξίζουν αυτή την αγορά."],
    vida: ["You don't think they can make {n}. If you are right, their bid counts double for you.", "Δεν πιστεύεις ότι βγάζουν {n}. Αν έχεις δίκιο, η αγορά τους μετράει διπλή για εσάς."],
    answer: ["Your hand is strong enough to raise the stakes on {n}.", "Το χέρι σου αντέχει να ανεβάσεις κι άλλο το {n}."],
  },
  rows: { bid: ["The bid", "Αγορά"], tricks: ["Card points", "Πόντοι από χαρτιά"], melds: ["Runs and fours", "Σειρές και καρέ"], pair: ["King and queen", "Ρήγας και ντάμα"] },
  notes: {
    made: ["{who}: reached {n} points and kept the bid.", "{who}: έφτασαν {n} πόντους και η αγορά βγήκε."],
    failed: ["{who}: reached only {n} points, so the bid is lost.", "{who}: έφτασαν μόνο {n} πόντους, άρα η αγορά χάθηκε."],
    capo: ["{who}: all eight tricks!", "{who}: και οι οκτώ μπάζες!"],
  },
  sort: (hand, v) => bySuit(hand, v.bid?.suit ?? null, ORDER, TRUMP_ORDER),
  tricks: { of: (v) => v, winner: (trick, v) => winnerOf(trick, v.trump, beloteHeight).seat },
  Middle: ({ view, words }) => (view.phase === "bidding" ? (
    <p class="middle-note big">{view.bid ? <><b>{view.bid.points}</b>{view.vida > 0 && <small>{words(CALLS[view.vida - 1]!)}</small>}</> : words(["From 80 up", "Από 80 και πάνω"])}</p>
  ) : null),
  lessons: [
    {
      id: "bid",
      title: { en: "Bidding", el: "Η αγορά" },
      steps: [
        tell(["Two against two, with eight cards each from 7 to ace. In turn you promise a number of points with trumps of your choice: 80, 90, 100 and so on. Three passes in a row end the bidding.", "Δύο εναντίον δύο, με οκτώ χαρτιά από 7 ως άσο. Με τη σειρά υπόσχεσαι πόντους με το κόζι που θέλεις: 80, 90, 100 και πάει λέγοντας. Τρία πάσο στη σειρά κλείνουν την αγορά."]),
        choose(["The others bid 90. What may you say?", "Οι άλλοι είπαν 90. Τι μπορείς να πεις;"], [["90 in another suit", "90 σε άλλο κόζι"], ["100, or pass", "100, ή πάσο"]], 1, ["Yes. Each bid must be higher than the last.", "Ναι. Κάθε αγορά πρέπει να είναι μεγαλύτερη από την προηγούμενη."], ["A new bid must be higher, whatever the suit.", "Η νέα αγορά πρέπει να είναι μεγαλύτερη, όποιο κι αν είναι το κόζι."]),
        choose(["You are sure that they can't make it. What do you say?", "Είσαι βέβαιος ότι δεν τη βγάζουν. Τι λες;"], [["Pass", "Πάσο"], ["Vida!", "Βίδα!"]], 1, ["Yes! Now the bid counts twice. They can answer with a kontra: four times.", "Ναι! Τώρα η αγορά μετράει δύο φορές. Μπορούν να απαντήσουν με κόντρα: τέσσερις φορές."], ["Say “vida”, and the bid counts double.", "Πες «βίδα», και η αγορά μετράει διπλή."]),
      ],
    },
    {
      id: "count",
      title: { en: "Counting", el: "Το μέτρημα" },
      steps: [
        tell(["In trumps the jack (20) and the 9 (14) are the best cards. Every ace is 11, every 10 is 10, king 4, queen 3, other jacks 2. The last trick brings 10 more. That makes 162.", "Στα κόζια καλύτερα είναι ο βαλές (20) και το 9 (14). Κάθε άσος είναι 11, κάθε 10 δέκα, ο ρήγας 4, η ντάμα 3, οι άλλοι βαλέδες 2. Η τελευταία μπάζα δίνει 10 ακόμη. Σύνολο 162."]),
        howMany(["Points are rounded to tens. You took 87. How much do you write?", "Οι πόντοι στρογγυλεύονται σε δεκάδες. Πήρατε 87. Πόσα γράφετε;"], [80, 87, 90], round(87, false), ["Right. A 6 at the end goes up only for the side that took the jack of trumps.", "Σωστά. Με 6 στο τέλος ανεβαίνει μόνο η πλευρά που πήρε τον βαλέ στα κόζια."], ["Round to the nearest ten.", "Στρογγύλεψε στην πιο κοντινή δεκάδα."]),
        choose(["You have a run of three, the others have a run of four. Whose runs count?", "Έχετε τρία στη σειρά, οι άλλοι τέσσερα. Ποιανού μετράνε;"], [["Both", "Και των δύο"], ["Only the others'", "Μόνο των άλλων"]], counting([cards("9S 8S 7S"), cards("AH KH QH JH"), [], []], "D")[0]!.length > 0 ? 0 : 1, ["Yes. Only the side with the best run or four counts them.", "Ναι. Μετράει μόνο η πλευρά με την καλύτερη σειρά ή καρέ."], ["Only the side with the best one counts its runs and fours.", "Μετράει τα δικά της μόνο η πλευρά με το καλύτερο."]),
      ],
    },
    {
      id: "play",
      title: { en: "Which cards you may play", el: "Ποια χαρτιά επιτρέπονται" },
      steps: [
        pickAll(["Follow the suit that was led. In trumps you must also go higher if you can. Spades are trumps. Which cards may you play?", "Ακολουθείς το φύλλο. Στα κόζια πρέπει και να ανεβαίνεις αν μπορείς. Κόζι είναι το μπαστούνι. Ποια επιτρέπονται;"], "7S 9S JS AH", (c) => beloteLegal(cards("7S 9S JS AH"), table("AS"), "S", "trumps").includes(c), ["Yes. Only the 9 and the jack beat the ace of trumps.", "Ναι. Μόνο το 9 και ο βαλές κερδίζουν τον άσο στα κόζια."], ["In trumps the order is jack, 9, ace, 10, king, queen, 8, 7.", "Στα κόζια η σειρά είναι βαλές, 9, άσος, 10, ρήγας, ντάμα, 8, 7."], { trick: "AS", trump: "S" }),
      ],
    },
  ],
};
