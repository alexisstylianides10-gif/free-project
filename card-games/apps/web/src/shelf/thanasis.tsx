import { type Action, type View as Extra } from "@cards/thanasis";
import { type Card, JOKER, arrange, rankOf, split } from "@cards/kit";
import { type Pair, type Spec, type View, both } from "./spec.ts";
import { cards, choose, howMany, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const wildWith = (rank: string) => (card: Card) => card === JOKER || rankOf(card) === rank;
const RANK: Record<string, Pair> = { A: ["Aces", "Οι άσοι"], T: ["Tens", "Τα 10"], J: ["Jacks", "Οι βαλέδες"], Q: ["Queens", "Οι ντάμες"], K: ["Kings", "Οι ρηγάδες"] };

export const thanasis: Spec<V, Action> = {
  id: "thanasis",
  title: ["Thanasis", "Θανάσης"],
  asked: "θανάση",
  tagline: ["Get all ten cards into groups, and say “Thanasis!”", "Βάλε και τα δέκα χαρτιά σε ομάδες, και κλείσε!"],
  hero: ["6C", "6D", "6S", "XX"],
  seats: [2, 3, 4],
  pairs: false,
  lowWins: true,
  option: { key: "target", label: ["The game ends at", "Το παιχνίδι τελειώνει στους"], values: [[100, both(100)], [200, both(200)]] },
  counts: [
    [["Cards outside your groups", "Χαρτιά έξω από τις ομάδες"], ["Points against you", "Πόντοι εναντίον σου"]],
    [["2 to 10", "2 ως 10"], ["Their number", "Ο αριθμός τους"]],
    [["King, queen, jack", "Ρήγας, ντάμα, βαλές"], ["10 points", "10 πόντοι"]],
    [["Ace", "Άσος"], ["1 point", "1 πόντος"]],
    [["Joker", "Τζόκερ"], ["20 points", "20 πόντοι"]],
    [["At the end", "Στο τέλος"], ["The fewest points win", "Κερδίζουν οι λιγότεροι πόντοι"]],
  ],
  about(v) {
    const [en, el] = RANK[v.wild] ?? [`All ${v.wild}s`, `Τα ${v.wild}`];
    return [`${en} and jokers stand for any card`, `${el} και οι τζόκερ παίρνουν όποια θέση θέλεις`];
  },
  note: (v, s) => (s === v.seat && v.phase === "playing" ? [`${v.rest.length} loose`, `${v.rest.length} έξω`] : both("–")),
  ask: () => ["Your turn: throw one card", "Σειρά σου: πέτα ένα χαρτί"],
  move: (a) => (a.type === "close" ? (a.card ? [`Close with [${a.card}]`, `Κλείσε με [${a.card}]`] : ["Close", "Κλείσε"]) : a.card ? [`Throw [${a.card}]`, `Πέτα [${a.card}]`] : ["Throw", "Πέτα"]),
  why: {
    only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
    close: ["All your other cards are in groups. Close and win the hand!", "Όλα τα άλλα χαρτιά σου είναι σε ομάδες. Κλείσε και κέρδισε την παρτίδα!"],
    useless: ["This card fits least with the others in your hand.", "Αυτό το χαρτί ταιριάζει λιγότερο με τα υπόλοιπα."],
    least: ["Everything here belongs together. Without this one you still have the most chances.", "Όλα εδώ δένουν μεταξύ τους. Χωρίς αυτό σου μένουν οι περισσότερες πιθανότητες."],
  },
  rows: { cost: ["Outside groups", "Έξω από ομάδες"] },
  notes: { closed: ["{who}: closed!", "{who}: έκλεισε!"], empty: ["The pack ran out, so everybody counts.", "Τελείωσε η τράπουλα, άρα μετράνε όλοι."] },
  sort: (hand) => [...hand],
  rummy: {
    deckLeft: (v) => v.deckLeft,
    beside: (v) => ({ card: v.turned, count: 1, label: ["This rank is wild", "Αυτά είναι μπαλαντέρ"] }),
    groups: (v) => v.groups.map((g) => ({ cards: g, wild: arrange(g, wildWith(v.wild))?.wild ?? null })),
    own: (v) => v.groups,
    drew: (v) => v.drew,
    deed: (v, seat) => {
      const last = v.thrown.findLast((x) => x.seat === seat);
      return last ? [`threw [${last.card}]`, `πέταξε [${last.card}]`] : null;
    },
    rest: (v, seat) => v.shown?.[seat]?.rest ?? null,
    thrown: (v) => v.thrown.map((x) => x.card),
    lawn: ["Your groups. Nobody else sees them", "Οι ομάδες σου. Δεν τις βλέπει κανείς άλλος"],
    empty: ["None yet. A group needs three cards or more.", "Καμία ακόμη. Μια ομάδα θέλει τρία χαρτιά και πάνω."],
  },
  lessons: [
    {
      id: "goal",
      title: { en: "Ten cards in groups", el: "Δέκα χαρτιά σε ομάδες" },
      steps: [
        tell(["You get ten cards and keep them in your hand. Collect the same rank in different suits, or a row in one suit. When all ten are in groups, you close.", "Παίρνεις δέκα χαρτιά και τα κρατάς στο χέρι. Μάζεψε ίδια χαρτιά σε διαφορετικά φύλλα, ή χαρτιά στη σειρά στο ίδιο φύλλο. Όταν μπουν και τα δέκα σε ομάδες, κλείνεις."], { cards: "8C 9C TC" }),
        pickAll(["One card is turned up at the start. All cards of its rank are wild, and so are jokers. A 9 is turned up. Which cards are wild?", "Στην αρχή ανοίγει ένα χαρτί. Όλα τα ίδια με αυτό είναι μπαλαντέρ, όπως και οι τζόκερ. Άνοιξε ένα 9. Ποια είναι μπαλαντέρ;"], "9H XX 6S 9D KC", wildWith("9"), ["Yes, both nines and the joker.", "Ναι, τα δύο 9 και ο τζόκερ."], ["Every 9, and the joker.", "Κάθε 9, και ο τζόκερ."]),
        choose(["Nines are wild. Is this a group?", "Τα 9 είναι μπαλαντέρ. Είναι αυτό ομάδα;"], [["Yes", "Ναι"], ["No", "Όχι"]], arrange(cards("4S 9H 6S") as Card[], wildWith("9")) ? 0 : 1, ["Yes, the 9 of hearts plays the 5 of spades. One wild card per group.", "Ναι, το 9 κούπα παίζει το 5 μπαστούνι. Ένα μπαλαντέρ σε κάθε ομάδα."], ["The 9 can stand for the 5 of spades.", "Το 9 μπορεί να πάρει τη θέση του 5 μπαστούνι."], { cards: "4S 9H 6S" }),
      ],
    },
    {
      id: "turn",
      title: { en: "Your turn", el: "Η σειρά σου" },
      steps: [
        tell(["Each turn starts with a new card from the pack. Then you throw one. Cards that were thrown never come back, so watch what goes.", "Κάθε σειρά αρχίζει με ένα χαρτί από την τράπουλα. Μετά πετάς ένα. Όσα πετιούνται δεν ξαναγυρίζουν, άρα πρόσεχε τι φεύγει."]),
        howMany(["Somebody closes and you hold these. The three eights are a group. How many points do you get?", "Κάποιος κλείνει κι εσύ έχεις αυτά. Τα τρία οχτάρια είναι ομάδα. Πόσους πόντους γράφεις;"], [14, 24, 38], split(cards("8H 8S 8D KS 4C") as Card[]).cost, ["Right, only the king and the 4 count.", "Σωστά, μετράνε μόνο ο ρήγας και το 4."], ["Cards in groups are free. King 10, and 4.", "Όσα είναι σε ομάδες δεν μετράνε. Ρήγας 10, και 4."], { cards: "8H 8S 8D KS 4C" }),
      ],
    },
  ],
};
