import { type Action, type View as Extra, meldPoints } from "@cards/bourloto";
import { beloteHeight, beloteLegal, belotePoints, meldsIn, winnerOf } from "@cards/kit";
import { CardFace } from "../Card.tsx";
import { BELOTE_WHY, ORDER, TRUMP_ORDER, showMelds } from "./belote.ts";
import { type Spec, type View, both, bySuit, pointsWord } from "./spec.ts";
import { cards, choose, howMany, pick, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const table = (text: string) => cards(text).map((card, seat) => ({ seat, card }));

export const bourloto: Spec<V, Action> = {
  id: "bourloto",
  title: ["Bourloto", "Μπουρλότο"],
  asked: "μπουρλότο",
  tagline: ["Belote the Greek way. Choose the trumps and win more than half.", "Διάλεξε κόζι και πάρε πάνω από τους μισούς πόντους."],
  hero: ["9H", "JH", "KH", "QH"],
  seats: [4],
  pairs: true,
  option: { key: "target", label: ["Play to", "Μέχρι τους"], values: [[500, both(500)], [1000, both(1000)]] },
  counts: [
    [["The jack and the 9 of trumps", "Ο βαλές και το 9 στα κόζια"], ["20 and 14 points", "20 και 14 πόντοι"]],
    [["Every ace and 10", "Κάθε άσος και 10"], ["11 and 10 points", "11 και 10 πόντοι"]],
    [["King, queen, jack", "Ρήγας, ντάμα, βαλές"], ["4, 3 and 2 points", "4, 3 και 2 πόντοι"]],
    [["The last trick", "Η τελευταία μπάζα"], ["10 points, or 90 with all eight tricks", "10 πόντοι, ή 90 μαζί με όλες τις μπάζες"]],
    [["Runs of 3, 4 and 5 cards", "Τρία, τέσσερα και πέντε στη σειρά"], ["20, 50 and 100 points", "20, 50 και 100 πόντοι"]],
    [["Four of a kind, 7 to ace", "Τέσσερα ίδια"], ["100 points", "100 πόντοι"]],
    [["King and queen of trumps", "Ρήγας και ντάμα στα κόζια"], ["20 points: the bourloto", "20 πόντοι: το μπουρλότο"]],
  ],
  about: (v) => {
    const thrown: [string, string] = v.thrownIn && v.trump === null ? ["Everyone passed: new cards. ", "Πάσο όλοι: νέα χαρτιά. "] : ["", ""];
    return v.trump === null ? [`${thrown[0]}Round ${v.round} of 2: who chooses the trumps?`, `${thrown[1]}Γύρος ${v.round} από 2: ποιος αγοράζει;`]
      : [`Trumps {${v.trump}}, chosen by ${v.taker! % 2 === v.seat % 2 ? "us" : "them"}`, `Κόζι {${v.trump}}, αγόρασαν ${v.taker! % 2 === v.seat % 2 ? "οι δικοί μας" : "οι άλλοι"}`];
  },
  note: (v, s) => pointsWord(v.points[s]!),
  says: (v, seat) => {
    if (v.phase === "choosing") return (seat - v.dealer + 3) % 4 < (v.turn - v.dealer + 3) % 4 ? ["Pass", "Πάσο"] : null;
    return showMelds(v, seat);
  },
  ask: (v) => (v.phase === "choosing" ? (v.round === 1 ? ["Take the open card's suit as trumps?", "Παίρνεις το ανοιχτό για κόζι;"] : ["Choose the trumps, or pass", "Διάλεξε κόζι, ή πάσο"]) : null),
  news: (v) => (v.trump ? { id: `${v.deal} trump`, title: both(`{${v.trump}}`), seat: v.taker! } : null),
  move: (a) => (a.type === "pass" ? ["Pass", "Πάσο"] : a.type === "take" ? [`Trumps {${a.suit}}`, `Κόζι {${a.suit}}`] : [`Play [${a.card}]`, `Παίξε [${a.card}]`]),
  why: {
    ...BELOTE_WHY,
    take: ["With {n} cards of {suit} in your hand, your side should get more than half of the points.", "Με {n} χαρτιά {suit} στο χέρι, μάλλον παίρνετε πάνω από τους μισούς πόντους."],
    pass: ["This hand is too weak. If you choose and don't get more than half, the others get everything.", "Το χέρι είναι αδύναμο. Αν αγοράσεις και δεν πάρετε πάνω από τους μισούς, τα παίρνουν όλα οι άλλοι."],
  },
  rows: { tricks: ["Card points", "Πόντοι από χαρτιά"], melds: ["Runs and fours", "Σειρές και καρέ"], pair: ["Bourloto", "Μπουρλότο"] },
  notes: {
    made: ["{who}: chose the trumps and got more than half.", "{who}: αγόρασαν και βγήκαν."],
    capo: ["{who}: all eight tricks!", "{who}: και οι οκτώ μπάζες, καπότο!"],
    mesa: ["{who}: chose the trumps but didn't get more than half. The others take it all.", "{who}: αγόρασαν και μπήκαν μέσα. Τα παίρνουν όλα οι άλλοι."],
  },
  sort: (hand, v) => bySuit(hand, v.trump, ORDER, TRUMP_ORDER),
  tricks: { of: (v) => v, winner: (trick, v) => winnerOf(trick, v.trump, beloteHeight).seat },
  Middle: ({ view, words }) => (view.phase === "choosing" ? (
    <div class="open-card">
      <span class="card"><CardFace card={view.turned} /></span>
      <b>{words(view.round === 1 ? ["This suit?", "Αυτό το κόζι;"] : ["Any other suit", "Όποιο κόζι θέλεις"])}</b>
    </div>
  ) : null),
  lessons: [
    {
      id: "cards",
      title: { en: "What cards are worth", el: "Τι αξίζουν τα χαρτιά" },
      steps: [
        tell(["Two against two, with 32 cards from 7 to ace. Partners sit opposite. Outside trumps, the 10 is the second best card, right after the ace.", "Δύο εναντίον δύο, με 32 χαρτιά από 7 ως άσο. Το ταίρι κάθεται απέναντι. Έξω από τα κόζια, το 10 είναι το δεύτερο καλύτερο, αμέσως μετά τον άσο."], { cards: "AS TS KS QS JS 9S 8S 7S" }),
        pick(["In trumps, the jack is on top and the 9 comes next. Hearts are trumps. Which card is the strongest?", "Στα κόζια πρώτος είναι ο βαλές και μετά το 9. Κόζι είναι η κούπα. Ποιο είναι το πιο δυνατό;"], "AH 9H KH JS", (c) => c === "9H", ["Yes, the 9 of trumps beats the ace. It is worth 14 points.", "Ναι, το 9 στα κόζια κερδίζει τον άσο. Αξίζει 14 πόντους."], ["The jack here is not a trump. What comes after the trump jack?", "Ο βαλές εδώ δεν είναι κόζι. Τι έρχεται μετά τον βαλέ στα κόζια;"], { trump: "H" }),
        howMany(["Hearts are trumps. How many points are in this trick?", "Κόζι είναι η κούπα. Πόσους πόντους έχει η μπάζα;"], [15, 21, 28], cards("AS TS 7S 8S").reduce((sum, c) => sum + belotePoints(c, "H"), 0), ["Right: 11 for the ace and 10 for the 10. Sevens and eights are worth nothing.", "Σωστά: 11 ο άσος και 10 το 10. Τα 7 και τα 8 δεν αξίζουν τίποτα."], ["The ace is 11 and the 10 is 10. Sevens and eights are worth nothing.", "Ο άσος είναι 11 και το 10 δέκα. Τα 7 και τα 8 δεν αξίζουν τίποτα."], { trick: "AS TS 7S 8S", trump: "H" }),
      ],
    },
    {
      id: "choose",
      title: { en: "Choosing the trumps", el: "Η αγορά" },
      steps: [
        tell(["Everyone gets five cards, and one more lies open. In turn you may take its suit as trumps. If nobody does, any suit can be chosen in a second round. Then all get eight cards.", "Ο καθένας παίρνει πέντε χαρτιά, κι ένα μένει ανοιχτό. Με τη σειρά μπορείς να το πάρεις για κόζι. Αν δεν το θέλει κανείς, στον δεύτερο γύρο διαλέγεις όποιο κόζι θέλεις. Μετά έχουν όλοι οκτώ χαρτιά."]),
        choose(["You chose the trumps and got 78 points. The others got 84. What happens?", "Αγόρασες και πήρατε 78 πόντους. Οι άλλοι πήραν 84. Τι γίνεται;"], [["Everyone keeps their points", "Κρατάει ο καθένας τους πόντους του"], ["The others get everything", "Τα παίρνουν όλα οι άλλοι"]], 1, ["Right. Whoever chooses must get more than half.", "Σωστά. Όποιος αγοράζει πρέπει να πάρει πάνω από τους μισούς."], ["Whoever chooses must get more than half, or lose it all.", "Όποιος αγοράζει πρέπει να πάρει πάνω από τους μισούς, αλλιώς τα χάνει όλα."]),
        howMany(["Runs in one suit and four of a kind bring extra points by themselves. What is this run worth?", "Οι σειρές στο ίδιο φύλλο και τα τέσσερα ίδια φέρνουν μόνα τους πόντους. Πόσο αξίζει αυτή η σειρά;"], [20, 50, 100], meldPoints(meldsIn(cards("9S TS JS QS"))[0]!), ["Yes: 20 for three cards, 50 for four, 100 for five.", "Ναι: 20 για τρία χαρτιά, 50 για τέσσερα, 100 για πέντε."], ["There are four cards in a row: 9, 10, jack, queen.", "Είναι τέσσερα στη σειρά: 9, 10, βαλές, ντάμα."], { cards: "9S TS JS QS" }),
      ],
    },
    {
      id: "play",
      title: { en: "Which cards you may play", el: "Ποια χαρτιά επιτρέπονται" },
      steps: [
        pickAll(["You must follow suit, and go higher if you can. Which cards may you play?", "Ακολουθείς το φύλλο και ανεβαίνεις αν μπορείς. Ποια επιτρέπονται;"], "7H AH QS 9C", (c) => beloteLegal(cards("7H AH QS 9C"), table("KH"), "S", "always").includes(c), ["Yes. The ace is higher, so the 7 has to wait.", "Ναι. Ο άσος είναι μεγαλύτερος, άρα το 7 περιμένει."], ["You have hearts, and one of them beats the king.", "Έχεις κούπες, και μία κερδίζει τον ρήγα."], { trick: "KH", trump: "S" }),
        pickAll(["You have no hearts. Which cards may you play?", "Δεν έχεις κούπες. Ποια χαρτιά επιτρέπονται;"], "7S QS AC 9C", (c) => beloteLegal(cards("7S QS AC 9C"), table("KH"), "S", "always").includes(c), ["Right. Without the suit you must play a trump.", "Σωστά. Χωρίς το φύλλο πρέπει να κόψεις με κόζι."], ["Without the suit you must play a trump if you have one.", "Χωρίς το φύλλο πρέπει να ρίξεις κόζι, αν έχεις."], { trick: "KH", trump: "S" }),
      ],
    },
  ],
};
