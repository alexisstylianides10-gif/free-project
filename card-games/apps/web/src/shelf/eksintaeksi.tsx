import { type Action, type View as Extra, height, playable, pointsOf } from "@cards/eksintaeksi";
import { winnerOf } from "@cards/kit";
import { CardFace } from "../Card.tsx";
import { type Spec, type View, both, bySuit } from "./spec.ts";
import { cards, choose, howMany, pick, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const table = (text: string) => cards(text).map((card, seat) => ({ seat, card }));

export const eksintaeksi: Spec<V, Action> = {
  id: "eksintaeksi",
  title: ["66", "66"],
  asked: "εξηνταέξι",
  tagline: ["Eksintaeksi: a quick duel. The first to 66 points takes the hand.", "Εξηνταέξι: γρήγορη μονομαχία. Όποιος φτάσει πρώτος τους 66 κερδίζει."],
  hero: ["9S", "KH", "QH", "AS"],
  seats: [2],
  pairs: false,
  option: { key: "target", label: ["Play to", "Μέχρι τα"], values: [[7, both(7)], [11, both(11)]] },
  counts: [
    [["Ace, 10, king, queen, jack", "Άσος, 10, ρήγας, ντάμα, βαλές"], ["11, 10, 4, 3 and 2 points", "11, 10, 4, 3 και 2 πόντοι"]],
    [["King and queen of one suit", "Ρήγας και ντάμα ίδιοι"], ["20 points, or 40 in trumps", "20 πόντοι, ή 40 στα κόζια"]],
    [["The last trick", "Η τελευταία μπάζα"], ["10 points", "10 πόντοι"]],
    [["Winning a hand", "Κάθε παρτίδα"], ["1 game point", "1 βαθμός"]],
    [["The other has less than 33", "Ο άλλος έχει κάτω από 33"], ["2 game points", "2 βαθμοί"]],
    [["The other has no trick", "Ο άλλος δεν έχει μπάζα"], ["3 game points", "3 βαθμοί"]],
  ],
  about(v) {
    if (v.closed !== null) return [`Trumps {${v.trump}} · ${v.closed === v.seat ? "you" : "they"} closed the pack`, `Κόζι {${v.trump}} · η τράπουλα έκλεισε${v.closed === v.seat ? " από εσένα" : ""}`];
    return v.strict ? [`Trumps {${v.trump}} · now you must follow suit`, `Κόζι {${v.trump}} · τώρα ακολουθείς φύλλο`] : [`Trumps {${v.trump}} · any card may be played`, `Κόζι {${v.trump}} · παίζεις ό,τι θέλεις`];
  },
  note: (v, s) => (v.waiting[s]! > 0 ? [`${v.points[s]} of 66 (+${v.waiting[s]})`, `${v.points[s]} από 66 (+${v.waiting[s]})`] : [`${v.points[s]} of 66`, `${v.points[s]} από 66`]),
  news: (v) => (v.said ? { id: `${v.deal} ${v.said.seat} ${v.said.n} ${v.tricksWon.join()}`, title: both(`+${v.said.n}`), note: ["{who}: king and queen", "{who}: ρήγας και ντάμα"], seat: v.said.seat } : v.closed !== null ? { id: `${v.deal} closed`, title: ["Closed!", "Κλείσιμο!"], seat: v.closed } : null),
  move: (a) => (a.type === "swap" ? ["Swap the 9", "Άλλαξε το 9"] : a.type === "close" ? ["Close the pack", "Κλείσε την τράπουλα"] : [`Play [${a.card}]`, `Παίξε [${a.card}]`]),
  loud: (a) => a.type === "close",
  why: {
    only: ["It is the only card you may play.", "Είναι το μόνο χαρτί που επιτρέπεται."],
    swap: ["The 9 of trumps can be swapped for the better card under the pack. That costs nothing.", "Το 9 στα κόζια αλλάζει με το καλύτερο χαρτί κάτω από την τράπουλα. Δεν κοστίζει τίποτα."],
    close: ["Your hand looks strong enough to reach 66 with what you hold. After closing nobody draws any more.", "Το χέρι σου μοιάζει αρκετό για να φτάσεις τους 66. Μετά το κλείσιμο δεν τραβάει κανείς."],
    pair: ["King and queen of one suit: play one of them and get {n} points at once.", "Ρήγας και ντάμα στο ίδιο φύλλο: παίξε ένα από τα δύο και παίρνεις αμέσως {n} πόντους."],
    leadStrict: ["The other player must follow suit now, so strong cards take tricks.", "Τώρα ο άλλος πρέπει να ακολουθήσει, άρα τα δυνατά χαρτιά παίρνουν μπάζες."],
    leadLow: ["A cheap card. The other player may beat it with anything, so risk little.", "Φτηνό χαρτί. Ο άλλος μπορεί να το πάρει με ό,τι θέλει, άρα ρίσκαρε λίγα."],
    average: ["No simple rule here. It did best on average when I tried many hands the other could hold.", "Εδώ δεν υπάρχει απλός κανόνας. Βγήκε το καλύτερο κατά μέσο όρο όταν δοκίμασα πολλά χέρια που μπορεί να έχει ο άλλος."],
    cheap: ["This trick isn't worth a good card. Throw something cheap.", "Αυτή η μπάζα δεν αξίζει καλό χαρτί. Πέτα κάτι φτηνό."],
    ruff: ["A trump takes this trick, and it has {n} points.", "Με κόζι παίρνεις την μπάζα, που έχει {n} πόντους."],
    win: ["This takes the trick, with {n} points in it.", "Έτσι παίρνεις την μπάζα, με {n} πόντους μέσα."],
  },
  rows: { points: ["Points", "Πόντοι"] },
  notes: {
    out: ["{who}: reached 66 first.", "{who}: πρώτος στους 66."],
    closedFailed: ["Whoever closed didn't get there. The points go to: {who}.", "Όποιος έκλεισε δεν τα κατάφερε. Οι βαθμοί πάνε σε: {who}."],
    more: ["Nobody reached 66. {who}: more points.", "Κανείς δεν έφτασε 66. {who}: περισσότεροι πόντοι."],
    draw: ["Both have the same. Nobody scores.", "Ίσοι πόντοι. Δεν γράφει κανείς."],
  },
  sort: (hand, v) => bySuit(hand, v.trump, "9JQKTA"),
  tricks: { of: (v) => v, winner: (trick, v) => winnerOf(trick, v.trump, height).seat },
  Middle: ({ view, words }) => (
    <div class={`talon ${view.closed !== null ? "closed" : ""}`}>
      {view.turned && <span class="card turned"><CardFace card={view.turned} /></span>}
      <span class="card back">{view.deckLeft}</span>
      <b>{words(view.closed !== null ? ["closed", "κλειστή"] : view.deckLeft === 0 ? ["no pack left", "τέλος"] : ["pack", "τράπουλα"])}</b>
    </div>
  ),
  lessons: [
    {
      id: "start",
      title: { en: "Two players, 24 cards", el: "Δύο παίκτες, 24 χαρτιά" },
      steps: [
        tell(["You get six cards. The card under the pack shows the trumps. The order is ace, 10, king, queen, jack, 9. After each trick both draw a card, the winner first.", "Παίρνεις έξι χαρτιά. Το χαρτί κάτω από την τράπουλα δείχνει το κόζι. Η σειρά είναι άσος, 10, ρήγας, ντάμα, βαλές, 9. Μετά από κάθε μπάζα τραβούν και οι δύο από ένα, πρώτα όποιος κέρδισε."]),
        choose(["There are still cards in the pack. The other player led a spade, and you hold [AS TH JD]. Which of them may you play?", "Η τράπουλα έχει ακόμη χαρτιά. Ο άλλος βγήκε με μπαστούνι, κι εσύ έχεις [AS TH JD]. Ποια επιτρέπονται;"], [["Only the ace of spades", "Μόνο ο άσος μπαστούνι"], ["All three", "Και τα τρία"]], playable(cards("AS TH JD"), table("KS"), "H", false).length === 3 ? 1 : 0, ["Yes. While there is a pack, you may play anything.", "Ναι. Όσο υπάρχει τράπουλα, παίζεις ό,τι θέλεις."], ["While there is a pack, nobody has to follow suit.", "Όσο υπάρχει τράπουλα, δεν χρειάζεται να ακολουθήσεις."], { trick: "KS", trump: "H" }),
        pick(["Now the pack is empty. Follow suit and take the trick if you can. Which card is allowed?", "Τώρα η τράπουλα τελείωσε. Ακολουθείς και παίρνεις την μπάζα αν μπορείς. Ποιο επιτρέπεται;"], "9S AS TH JD", (c) => playable(cards("9S AS TH JD"), table("KS"), "H", true).includes(c), ["Right. You have spades, and the ace is the one that wins.", "Σωστά. Έχεις μπαστούνια, και ο άσος είναι αυτός που κερδίζει."], ["You must follow suit, and you must win if you can.", "Πρέπει να ακολουθήσεις, και να κερδίσεις αν μπορείς."], { trick: "KS", trump: "H" }),
      ],
    },
    {
      id: "points",
      title: { en: "The race to 66", el: "Ο δρόμος για τους 66" },
      steps: [
        howMany(["What is this trick worth?", "Πόσο αξίζει αυτή η μπάζα;"], [14, 15, 21], cards("AS KS").reduce((n, c) => n + pointsOf(c), 0), ["Right: 11 and 4.", "Σωστά: 11 και 4."], ["The ace is 11 and the king 4.", "Ο άσος είναι 11 και ο ρήγας 4."], { trick: "AS KS" }),
        tell(["With king and queen of one suit in your hand, lead one of them: that is 20 points, or 40 in trumps. They count once you have won a trick.", "Με ρήγα και ντάμα του ίδιου φύλλου, βγες με ένα από τα δύο: 20 πόντοι, ή 40 στα κόζια. Μετράνε μόλις πάρεις μια μπάζα."], { cards: "KD QD" }),
        choose(["You close the pack. What changes?", "Κλείνεις την τράπουλα. Τι αλλάζει;"], [["Nobody draws, and suits must be followed", "Δεν τραβάει κανείς, και ακολουθείτε φύλλο"], ["The hand is over", "Τελειώνει η παρτίδα"]], 0, ["Yes. But if you then don't reach 66, the other player gets 2 or 3 points.", "Ναι. Αν όμως μετά δεν φτάσεις 66, ο άλλος παίρνει 2 ή 3 βαθμούς."], ["You still play your cards, but without drawing new ones.", "Παίζετε τα χαρτιά σας, χωρίς να τραβάτε καινούρια."]),
      ],
    },
  ],
};
