import { type Action, type View as Extra } from "@cards/koumkan";
import { type Card, arrange, costIn } from "@cards/kit";
import { type Pair, type Spec, type View, both, cardsWord } from "./spec.ts";
import { cards, choose, howMany, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const isGroup = (text: string) => (arrange(cards(text) as Card[]) ? 0 : 1);
const YES_NO: Pair[] = [["Yes", "Ναι"], ["No", "Όχι"]];

export const koumkan: Spec<V, Action> = {
  id: "koumkan",
  title: ["Koum Kan", "Κουμκάν"],
  asked: "κουμκάν",
  tagline: ["Sets and runs from two packs. Empty your hand first.", "Ομάδες και σειρές με δύο τράπουλες. Άδειασε πρώτος το χέρι σου."],
  hero: ["7H", "8H", "9H", "XX"],
  seats: [2, 3, 4],
  pairs: false,
  lowWins: true,
  option: { key: "target", label: ["The game ends at", "Το παιχνίδι τελειώνει στους"], values: [[100, both(100)], [200, both(200)]] },
  counts: [
    [["Cards left in your hand", "Χαρτιά που μένουν στο χέρι"], ["Points against you", "Πόντοι εναντίον σου"]],
    [["2 to 10", "2 ως 10"], ["Their number", "Ο αριθμός τους"]],
    [["King, queen, jack", "Ρήγας, ντάμα, βαλές"], ["10 points", "10 πόντοι"]],
    [["Ace", "Άσος"], ["1 point", "1 πόντος"]],
    [["Joker", "Τζόκερ"], ["20 points", "20 πόντοι"]],
    [["At the end", "Στο τέλος"], ["The fewest points win", "Κερδίζουν οι λιγότεροι πόντοι"]],
  ],
  about: () => ["Fewest points win", "Κερδίζουν οι λιγότεροι πόντοι"],
  note: (v, s) => cardsWord(v.handSizes[s]!),
  move(a): Pair {
    switch (a.type) {
      case "draw": return ["Take from the pack", "Πάρε από την τράπουλα"];
      case "pick": return ["Take the open card", "Πάρε το ανοιχτό"];
      case "lay": return a.cards.length === 0 ? ["Put down", "Κατέβασε"] : [`Put down [${a.cards.join(" ")}]`, `Κατέβασε [${a.cards.join(" ")}]`];
      case "add": return [`Add [${a.card}]`, `Πρόσθεσε [${a.card}]`];
      case "discard": return a.card ? [`Throw [${a.card}]`, `Πέτα [${a.card}]`] : ["Throw", "Πέτα"];
    }
  },
  why: {
    only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
    draw: ["The open card doesn't help you much. Try your luck with the pack.", "Το ανοιχτό δεν σε βοηθάει πολύ. Δοκίμασε την τύχη σου με την τράπουλα."],
    pick: ["{card} makes a group with your cards.", "Το {card} κάνει ομάδα με τα χαρτιά σου."],
    lay: ["Cards on the table no longer count against you. That saves {n} points.", "Ό,τι είναι στο τραπέζι δεν μετράει πια εναντίον σου. Γλιτώνεις {n} πόντους."],
    out: ["That is your whole hand. You win this hand!", "Αυτό είναι όλο σου το χέρι. Κερδίζεις την παρτίδα!"],
    add: ["It fits a group on the table, and saves you {n} points.", "Ταιριάζει σε ομάδα στο τραπέζι και γλιτώνεις {n} πόντους."],
    useless: ["This card fits least with the others in your hand.", "Αυτό το χαρτί ταιριάζει λιγότερο με τα υπόλοιπα."],
    least: ["Everything here belongs together. This one costs you least.", "Όλα εδώ δένουν μεταξύ τους. Αυτό σου κοστίζει λιγότερο."],
  },
  rows: { cost: ["Left in the hand", "Έμειναν στο χέρι"] },
  notes: { closed: ["{who}: out of cards!", "{who}: άδειασε το χέρι!"], empty: ["The pack ran out twice, so everybody counts.", "Η τράπουλα τελείωσε δύο φορές, άρα μετράνε όλοι."] },
  sort: (hand) => [...hand],
  rummy: {
    deckLeft: (v) => v.deckLeft,
    beside: (v) => ({ card: v.pile.at(-1) ?? null, count: v.pile.length, label: ["Thrown cards", "Πεταμένα χαρτιά"] }),
    groups: (v) => v.groups,
    own: (v) => v.best,
    drew: (v) => v.drew,
    deed: (v, seat) => {
      const n = v.groups.filter((g) => g.seat === seat).length;
      return n === 0 ? null : n === 1 ? ["1 group down", "1 ομάδα κάτω"] : [`${n} groups down`, `${n} ομάδες κάτω`];
    },
    rest: (v, seat) => v.left?.[seat] ?? null,
    lawn: ["Groups on the table", "Ομάδες στο τραπέζι"],
    empty: ["Nothing yet. A group needs three cards or more.", "Τίποτα ακόμη. Μια ομάδα θέλει τρία χαρτιά και πάνω."],
  },
  lessons: [
    {
      id: "groups",
      title: { en: "What belongs together", el: "Τι κάνει ομάδα" },
      steps: [
        tell(["You get ten cards. Collect sets, which are the same rank in different suits, and runs, which are cards in a row in one suit. A group has three cards or more.", "Παίρνεις δέκα χαρτιά. Μάζεψε ίδια χαρτιά σε διαφορετικά φύλλα, ή χαρτιά στη σειρά στο ίδιο φύλλο. Μια ομάδα έχει τρία χαρτιά και πάνω."], { cards: "5H 5S 5D" }),
        choose(["Is this a group?", "Είναι αυτό ομάδα;"], YES_NO, isGroup("JS QS KS"), ["Yes, a run in spades.", "Ναι, σειρά στα μπαστούνια."], ["Jack, queen, king in one suit is a run.", "Βαλές, ντάμα, ρήγας στο ίδιο φύλλο κάνουν σειρά."], { cards: "JS QS KS" }),
        choose(["And this one? Two packs, so there are two sevens of hearts.", "Κι αυτό; Με δύο τράπουλες, υπάρχουν δύο εφτάρια κούπα."], YES_NO, isGroup("7H 7H 7S"), ["Right, no. The suits in a set must differ.", "Σωστά, όχι. Τα φύλλα πρέπει να είναι διαφορετικά."], ["Each suit may be in a set only once.", "Κάθε φύλλο μπαίνει μόνο μία φορά."], { cards: "7H 7H 7S" }),
        choose(["A joker stands for any card. Is this a group?", "Ο τζόκερ παίρνει τη θέση όποιου χαρτιού θέλεις. Είναι ομάδα;"], YES_NO, isGroup("4C XX 6C"), ["Yes, the joker is the 5 of clubs. Only one joker per group.", "Ναι, ο τζόκερ είναι το 5 σπαθί. Μόνο ένας τζόκερ σε κάθε ομάδα."], ["The joker can be the 5 of clubs.", "Ο τζόκερ μπορεί να είναι το 5 σπαθί."], { cards: "4C XX 6C" }),
      ],
    },
    {
      id: "turn",
      title: { en: "Your turn", el: "Η σειρά σου" },
      steps: [
        tell(["First take a card: from the pack, or the open one. Then put groups down if you like. At the end throw one card. Once you have a group on the table, you may add cards to any group.", "Πρώτα παίρνεις ένα χαρτί: από την τράπουλα, ή το ανοιχτό. Μετά κατεβάζεις ομάδες, αν θέλεις. Στο τέλος πετάς ένα χαρτί. Αφού κατεβάσεις ομάδα, μπορείς να προσθέτεις σε όποια ομάδα θέλεις."]),
        howMany(["Somebody goes out and you still hold these. How many points do you get?", "Κάποιος άδειασε το χέρι του κι εσύ κρατάς αυτά. Πόσους πόντους γράφεις;"], [16, 26, 31], costIn(cards("KS 5D AH") as Card[]), ["Right: 10, 5 and 1. And here points are bad.", "Σωστά: 10, 5 και 1. Κι εδώ οι πόντοι είναι κακό πράγμα."], ["The king is 10, the 5 is 5, the ace 1.", "Ο ρήγας είναι 10, το 5 πέντε, ο άσος 1."], { cards: "KS 5D AH" }),
      ],
    },
  ],
};
