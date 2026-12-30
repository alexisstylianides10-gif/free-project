import { type Action, type View as Extra, playable, pointsIn, pointsOf } from "@cards/koupes";
import { winnerOf } from "@cards/kit";
import { type Spec, type View, both, bySuit, cardsWord } from "./spec.ts";
import { cards, choose, howMany, pick, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const table = (text: string) => cards(text).map((card, seat) => ({ seat, card }));

export const koupes: Spec<V, Action> = {
  id: "koupes",
  title: ["Koupes", "Κούπες"],
  asked: "κούπες",
  tagline: ["The Greek Hearts. Take no hearts, and run from the queen of spades.", "Μην παίρνεις κούπες, και τρέχα μακριά από την ντάμα μπαστούνι."],
  hero: ["2H", "AH", "QS", "KH"],
  seats: [4],
  pairs: false,
  lowWins: true,
  option: { key: "target", label: ["The game ends at", "Το παιχνίδι τελειώνει στους"], values: [[50, both(50)], [100, both(100)]] },
  counts: [
    [["Every heart", "Κάθε κούπα"], ["1 point against you", "1 πόντος εναντίον σου"]],
    [["The queen of spades", "Η ντάμα μπαστούνι"], ["13 points against you", "13 πόντοι εναντίον σου"]],
    [["All 26 points in one hand", "Και οι 26 πόντοι σε μια παρτίδα"], ["0 for you, 26 for everyone else", "0 για σένα, 26 για όλους τους άλλους"]],
    [["At the end", "Στο τέλος"], ["The fewest points win", "Κερδίζουν οι λιγότεροι πόντοι"]],
  ],
  about: (v) => (v.phase === "passing" ? ["Before the hand, three cards change places", "Πριν από την παρτίδα αλλάζουν θέση τρία χαρτιά"] : v.broken ? ["Hearts may be led now", "Τώρα μπορείς να βγεις με κούπα"] : ["Hearts can't be led yet", "Δεν βγαίνεις ακόμη με κούπα"]),
  note: (v, s) => (v.taken[s]! > 0 ? [`+${v.taken[s]}`, `+${v.taken[s]}`] : both("–")),
  ask: (v) => {
    if (v.phase !== "passing") return null;
    const left = 3 - v.given.length;
    const step = (v.passTo! - v.seat + 4) % 4;
    const [en, el] = cardsWord(left);
    return step === 1 ? [`Pass ${en} to the right`, `Δώσε ${el} δεξιά`] : step === 3 ? [`Pass ${en} to the left`, `Δώσε ${el} αριστερά`] : [`Pass ${en} across`, `Δώσε ${el} απέναντι`];
  },
  move: ({ type, card }) => (type === "pass" ? [`Pass [${card}]`, `Δώσε [${card}]`] : [`Play [${card}]`, `Παίξε [${card}]`]),
  why: {
    only: ["It is the only card you may play.", "Είναι το μόνο χαρτί που επιτρέπεται."],
    passSpade: ["High spades catch the queen, which costs 13 points. Get rid of this one now.", "Τα μεγάλα μπαστούνια τραβούν την ντάμα, που κοστίζει 13 πόντους. Διώξ' το τώρα."],
    passHigh: ["High cards win tricks, and here tricks are bad news.", "Τα μεγάλα χαρτιά παίρνουν μπάζες, κι εδώ οι μπάζες είναι κακό πράγμα."],
    passSuit: ["This leaves you with few cards of that suit. Soon you can throw your bad cards on it.", "Έτσι σου μένουν λίγα χαρτιά σε αυτό το φύλλο. Σύντομα θα πετάς πάνω του τα κακά σου χαρτιά."],
    leadLow: ["A low card. Somebody else will most likely take the trick.", "Μικρό χαρτί. Το πιθανότερο είναι να πάρει άλλος την μπάζα."],
    lead: ["The least dangerous card to lead with.", "Το πιο ακίνδυνο χαρτί για να βγεις."],
    giveQueen: ["You can't follow suit, so hand somebody the queen: 13 points!", "Δεν έχεις το φύλλο, άρα χάρισε την ντάμα σε άλλον: 13 πόντοι!"],
    giveHeart: ["You can't follow suit, so throw a heart on somebody else's trick.", "Δεν έχεις το φύλλο, άρα πέτα μια κούπα στην μπάζα κάποιου άλλου."],
    duck: ["Your highest card that stays below the best one on the table. You don't take the trick.", "Το μεγαλύτερο χαρτί σου που μένει κάτω από το καλύτερο στο τραπέζι. Δεν παίρνεις την μπάζα."],
    shed: ["A good chance to get rid of a dangerous card.", "Καλή ευκαιρία να φύγει ένα επικίνδυνο χαρτί."],
    free: ["You are last and the trick has no points. Take it with a high card.", "Παίζεις τελευταίος στη σειρά και η μπάζα δεν έχει πόντους. Πάρ' την με μεγάλο χαρτί."],
    average: ["No simple rule here. It cost the least on average when I tried many hands the others could hold.", "Εδώ δεν υπάρχει απλός κανόνας. Κόστισε το λιγότερο κατά μέσο όρο όταν δοκίμασα πολλά χέρια που μπορεί να έχουν οι άλλοι."],
  },
  rows: { taken: ["Points taken", "Πόντοι που πήρες"] },
  notes: { moon: ["{who}: all 26 points! That counts as 0, and everyone else gets 26.", "{who}: και οι 26 πόντοι! Αυτό μετράει 0, και όλοι οι άλλοι παίρνουν 26."] },
  sort: (hand) => bySuit(hand, null),
  tricks: { of: (v) => v, winner: (trick) => winnerOf(trick, null).seat, bad: (trick) => pointsIn(trick.map((p) => p.card)) > 0 },
  Middle: ({ view, words }) => (view.phase === "passing" && view.given.length === 3 ? <p class="middle-note">{words(["The others are choosing…", "Διαλέγουν οι άλλοι…"])}</p> : null),
  lessons: [
    {
      id: "aim",
      title: { en: "What you don't want", el: "Τι δεν θέλεις" },
      steps: [
        tell(["Four play, each alone, with 13 cards. The highest card of the suit that was led takes the trick. There are no trumps. You want as few points as you can.", "Παίζουν τέσσερις, ο καθένας μόνος, με 13 χαρτιά. Την μπάζα παίρνει το μεγαλύτερο χαρτί στο φύλλο που βγήκε. Δεν υπάρχει κόζι. Θέλεις όσο λιγότερους πόντους γίνεται."]),
        pickAll(["Which of these cards bring points?", "Ποια από αυτά τα χαρτιά φέρνουν πόντους;"], "3H QS QH AS KD", (c) => pointsOf(c) > 0, ["Yes. Every heart is 1 point, and the queen of spades is 13.", "Ναι. Κάθε κούπα είναι 1 πόντος, και η ντάμα μπαστούνι 13."], ["Hearts bring 1 point each, and one more card brings 13: the queen of spades.", "Οι κούπες φέρνουν από 1 πόντο, κι ένα ακόμη χαρτί φέρνει 13: η ντάμα μπαστούνι."]),
        howMany(["How many points does this trick bring?", "Πόσους πόντους φέρνει αυτή η μπάζα;"], [2, 13, 15], pointsIn(cards("KS QS 4H 9H")), ["Right: 13 for the queen and 1 for each heart.", "Σωστά: 13 η ντάμα και από 1 κάθε κούπα."], ["Count 13 for the queen and 1 for each heart.", "Μέτρα 13 για την ντάμα και 1 για κάθε κούπα."], { trick: "KS QS 4H 9H" }),
      ],
    },
    {
      id: "play",
      title: { en: "Playing a card", el: "Πώς παίζεις χαρτί" },
      steps: [
        tell(["First you pass three cards: to the right, then in the next hands to the left and across. In the fourth hand nobody passes. The 2 of clubs starts.", "Πρώτα δίνεις τρία χαρτιά: δεξιά, και στις επόμενες παρτίδες αριστερά και απέναντι. Στην τέταρτη δεν δίνει κανείς. Ξεκινάει το 2 σπαθί."]),
        pickAll(["Follow the suit that was led. Which cards may you play?", "Ακολουθείς το φύλλο που βγήκε. Ποια χαρτιά επιτρέπονται;"], "4D QD QS 7H", (c) => playable(cards("4D QD QS 7H"), table("9D"), false, true).includes(c), ["Yes, only diamonds.", "Ναι, μόνο καρό."], ["You have diamonds, so you must play one.", "Έχεις καρό, άρα πρέπει να παίξεις καρό."], { trick: "9D" }),
        pick(["You have no diamonds, so you may throw anything. Which card do you want to give away most?", "Δεν έχεις καρό, άρα πετάς ό,τι θέλεις. Ποιο χαρτί θέλεις περισσότερο να χαρίσεις;"], "2C QS 7H", (c) => pointsOf(c) === 13, ["That's 13 points for somebody else.", "13 πόντοι για κάποιον άλλον."], ["Something here costs 13 points.", "Κάτι εδώ κοστίζει 13 πόντους."], { trick: "9D KD" }),
        choose(["When may you lead a heart?", "Πότε μπορείς να βγεις με κούπα;"], [["Always", "Πάντα"], ["Once a heart has been thrown", "Αφού πέσει κάποια κούπα"]], 1, ["Right. Or when you have nothing but hearts. In the first trick no points may be thrown at all.", "Σωστά. Ή όταν έχεις μόνο κούπες. Στην πρώτη μπάζα δεν πετάς καθόλου πόντους."], ["Not before a heart has been thrown on another suit.", "Όχι πριν πέσει κάποια κούπα σε άλλο φύλλο."]),
        tell(["Brave? Take all 26 points in one hand and you get 0, while everyone else gets 26.", "Έχεις θάρρος; Πάρε και τους 26 πόντους σε μια παρτίδα και γράφεις 0, ενώ όλοι οι άλλοι γράφουν 26."]),
      ],
    },
  ],
};
