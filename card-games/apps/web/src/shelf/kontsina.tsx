import { type Action, type View as Extra, captures, count } from "@cards/kontsina";
import { type Spec, type View, both, byNumber, cardsWord } from "./spec.ts";
import { cards, choose, howMany, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;

export const kontsina: Spec<V, Action> = {
  id: "kontsina",
  title: ["Kontsina", "Κοντσίνα"],
  asked: "κοντσίνα",
  tagline: ["Take cards with the same number, or numbers that add up to it.", "Μάζεψε ίδια χαρτιά, ή χαρτιά που δίνουν το ίδιο άθροισμα."],
  hero: ["2C", "3H", "5S", "TD"],
  seats: [2, 4],
  pairs: true,
  option: { key: "target", label: ["Play to", "Μέχρι τους"], values: [[11, both(11)], [21, both(21)]] },
  counts: [
    [["Most cards", "Τα περισσότερα χαρτιά"], ["2 points", "2 πόντοι"]],
    [["Most clubs", "Τα περισσότερα σπαθιά"], ["1 point", "1 πόντος"]],
    [["The 10 of diamonds", "Το 10 καρό"], ["1 point", "1 πόντος"]],
    [["The 2 of clubs", "Το 2 σπαθί"], ["1 point", "1 πόντος"]],
  ],
  about: (v) => (v.deckLeft === 0 ? ["The last cards are dealt", "Μοιράστηκαν τα τελευταία χαρτιά"] : [`${v.deckLeft} cards still to deal`, `Μένουν ${v.deckLeft} χαρτιά στην τράπουλα`]),
  note: (v, s) => cardsWord(v.taken[s]!),
  move: (a) => (a.type === "lay" ? [`Lay [${a.card}] down`, `Άφησε κάτω [${a.card}]`] : [`Take [${a.cards.join(" ")}]`, `Πάρε [${a.cards.join(" ")}]`]),
  why: {
    only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
    take: ["You win {n} cards. Whoever has most cards at the end gets 2 points.", "Μαζεύεις {n} χαρτιά. Όποιος έχει τα περισσότερα στο τέλος παίρνει 2 πόντους."],
    clubs: ["You win {n} cards, with a club among them. Most clubs are worth a point.", "Μαζεύεις {n} χαρτιά, μαζί με σπαθί. Τα περισσότερα σπαθιά δίνουν πόντο."],
    two: ["That brings you the 2 of clubs: 1 point for sure.", "Έτσι παίρνεις το 2 σπαθί: 1 σίγουρος πόντος."],
    ten: ["That brings you the 10 of diamonds: 1 point for sure.", "Έτσι παίρνεις το 10 καρό: 1 σίγουρος πόντος."],
    lay: ["You can't take anything. This card gives the next player the least.", "Δεν μπορείς να πάρεις τίποτα. Αυτό το χαρτί δίνει τα λιγότερα στον επόμενο."],
    layPicture: ["Pictures don't add up with anything, so only the same picture can take it.", "Οι φιγούρες δεν αθροίζονται, άρα το παίρνει μόνο η ίδια φιγούρα."],
    wait: ["You could take something, but this way you should end up with more.", "Μπορείς να πάρεις κάτι, αλλά έτσι μάλλον θα κερδίσεις περισσότερα."],
  },
  rows: { most: ["Most cards", "Περισσότερα χαρτιά"], clubs: ["Most clubs", "Περισσότερα σπαθιά"], two: ["2 of clubs", "2 σπαθί"], ten: ["10 of diamonds", "10 καρό"] },
  notes: { left: ["The last {n} cards on the table went to whoever took last: {who}.", "Τα τελευταία χαρτιά στο τραπέζι ({n}) πήγαν σε όποιον πήρε τελευταίος: {who}."] },
  sort: byNumber,
  spread: { items: (v) => v.table.map((c) => ({ id: c, cards: [c] })), used: (a) => (a.type === "take" ? a.cards : []), last: (v) => v.last, step: (v) => v.played },
  lessons: [
    {
      id: "take",
      title: { en: "Taking cards", el: "Πώς παίρνεις χαρτιά" },
      steps: [
        tell(["You get four cards, and four lie open on the table. In turn everyone plays one card. When the hands are empty, everyone gets four new cards, until the pack is gone.", "Παίρνεις τέσσερα χαρτιά, και τέσσερα μένουν ανοιχτά στο τραπέζι. Με τη σειρά παίζει ο καθένας ένα. Όταν αδειάσουν τα χέρια, παίρνουν όλοι άλλα τέσσερα, μέχρι να τελειώσει η τράπουλα."]),
        pickAll(["A card takes one card with the same number. Or it takes numbers that add up to it. Which of your cards can take something?", "Ένα χαρτί παίρνει ένα ίδιο. Ή παίρνει χαρτιά που αθροίζονται στον αριθμό του. Ποια χαρτιά σου παίρνουν κάτι;"], "8S 5C KD 3H", (c) => captures(c, cards("5H 3D QS")).length > 0, ["Yes. 5 takes 5, 3 takes 3, and 8 takes 5 and 3 together.", "Ναι. Το 5 παίρνει το 5, το 3 το 3, και το 8 παίρνει 5 και 3 μαζί."], ["The same number works, and so does a sum: what is 5 + 3?", "Πιάνει ο ίδιος αριθμός, αλλά και το άθροισμα: πόσο κάνει 5 + 3;"], { trick: "5H 3D QS" }),
        choose(["Two queens lie on the table and you play a queen. What do you get?", "Στο τραπέζι είναι δύο ντάμες και παίζεις ντάμα. Τι παίρνεις;"], [["One of them", "Τη μία"], ["Both", "Και τις δύο"]], captures("QC", cards("QH QS"))[0]!.length === 1 ? 0 : 1, ["Right. One card, or one sum, for each card you play.", "Σωστά. Ένα χαρτί, ή ένα άθροισμα, για κάθε χαρτί που παίζεις."], ["You take only one equal card, or one sum.", "Παίρνεις μόνο ένα ίδιο χαρτί, ή ένα άθροισμα."], { trick: "QH QS" }),
      ],
    },
    {
      id: "points",
      title: { en: "What you want", el: "Τι θέλεις να μαζέψεις" },
      steps: [
        pickAll(["Two cards bring a point each by themselves. Which ones?", "Δύο χαρτιά δίνουν μόνα τους από έναν πόντο. Ποια;"], "2C TD AS KC", (c) => count([[c], []]).some((r) => (r.key === "two" || r.key === "ten") && r.values[0]! > 0), ["Yes, the 2 of clubs and the 10 of diamonds.", "Ναι, το 2 σπαθί και το 10 καρό."], ["One is a small club, the other a big diamond.", "Το ένα είναι μικρό σπαθί, το άλλο μεγάλο καρό."]),
        howMany(["You took 30 cards and 8 clubs, with the 2 of clubs. The others have the 10 of diamonds. How many points do you get?", "Πήρες 30 χαρτιά και 8 σπαθιά, μαζί με το 2 σπαθί. Οι άλλοι έχουν το 10 καρό. Πόσους πόντους παίρνεις;"], [2, 3, 4], 4, ["Right: 2 for most cards, 1 for most clubs, 1 for the 2 of clubs.", "Σωστά: 2 για τα περισσότερα χαρτιά, 1 για τα σπαθιά, 1 για το 2 σπαθί."], ["Most cards 2, most clubs 1, the 2 of clubs 1.", "Περισσότερα χαρτιά 2, περισσότερα σπαθιά 1, το 2 σπαθί 1."]),
      ],
    },
  ],
};
