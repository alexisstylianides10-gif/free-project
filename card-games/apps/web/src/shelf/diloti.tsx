import { type Action, type State, type View as Extra, count, moves } from "@cards/diloti";
import { type Pair, type Spec, type View, both, byNumber, cardsWord } from "./spec.ts";
import { cards, choose, howMany, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
/** The cards behind a move: loose ones, and those in declarations. */
const cardsOf = (items: readonly string[], v: Pick<V, "declared">) => items.flatMap((i) => v.declared.find((d) => d.id === i)?.cards ?? [i]);
const list = (items: readonly string[], v: V) => (items.length > 0 ? `[${cardsOf(items, v).join(" ")}]` : "");
const spot = (hand: string, loose: string, declared: State["declared"] = []) => ({ turn: 0, seats: 2, hands: [cards(hand), []], loose: cards(loose), declared });
const can = (type: Action["type"], card: string, at: ReturnType<typeof spot>) => moves(at).some((m) => m.type === type && m.card === card);

export const diloti: Spec<V, Action> = {
  id: "diloti",
  title: ["Diloti", "Δηλωτή"],
  asked: "δηλωτή",
  tagline: ["Take cards by their sum, or declare a number and come back for it.", "Μάζεψε με άθροισμα, ή δήλωσε έναν αριθμό και γύρνα να τον πάρεις."],
  hero: ["AS", "8H", "2C", "TD"],
  seats: [2, 4],
  pairs: true,
  option: { key: "target", label: ["Play to", "Μέχρι τους"], values: [[61, both(61)], [121, both(121)]] },
  counts: [
    [["A xeri: clearing the table", "Ξερή: καθαρίζεις το τραπέζι"], ["10 points", "10 πόντοι"]],
    [["Most cards", "Τα περισσότερα χαρτιά"], ["4 points", "4 πόντοι"]],
    [["The 10 of diamonds", "Το 10 καρό, το καλό δέκα"], ["2 points", "2 πόντοι"]],
    [["The 2 of clubs", "Το 2 σπαθί, το καλό δύο"], ["1 point", "1 πόντος"]],
    [["Each ace", "Κάθε άσος"], ["1 point", "1 πόντος"]],
  ],
  about: (v) => (v.deckLeft === 0 ? ["The last cards are dealt", "Μοιράστηκαν τα τελευταία χαρτιά"] : [`${v.deckLeft} cards still to deal`, `Μένουν ${v.deckLeft} χαρτιά στην τράπουλα`]),
  note(v, s) {
    const [en, el] = cardsWord(v.taken[s]!);
    const n = v.xeris[s]!;
    return n === 0 ? [en, el] : [`${en} · ${n} ${n === 1 ? "xeri" : "xeris"}`, `${el} · ${n} ${n === 1 ? "ξερή" : "ξερές"}`];
  },
  says: (v, seat) => (v.last?.seat === seat && v.last.declared !== null ? [`I declare ${v.last.declared}`, `Δηλώνω ${v.last.declared}`] : null),
  news: (v) => (v.last?.xeri ? { id: `${v.deal} ${v.played}`, title: ["Xeri!", "Ξερή!"], note: ["{who} +10", "{who} +10"], seat: v.last.seat } : null),
  move(a, v): Pair {
    if (a.type === "lay") return [`Lay [${a.card}] down`, `Άφησε κάτω [${a.card}]`];
    if (a.type === "take") return [`Take ${list(a.items, v)}`, `Πάρε ${list(a.items, v)}`];
    return [`Declare ${a.value}: [${[a.card, ...cardsOf(a.items, v)].join(" ")}]`, `Δήλωσε ${a.value}: [${[a.card, ...cardsOf(a.items, v)].join(" ")}]`];
  },
  why: {
    only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
    xeri: ["That clears the whole table: a xeri, 10 points!", "Έτσι καθαρίζεις όλο το τραπέζι: ξερή, 10 πόντοι!"],
    own: ["Your own declaration brings you {n} cards. Take it before somebody else does.", "Η δήλωσή σου σου δίνει {n} χαρτιά. Πάρ' την πριν την πάρει άλλος."],
    points: ["These cards bring you {n} points.", "Αυτά τα χαρτιά έχουν {n} πόντους."],
    take: ["You win {n} cards. Whoever has most cards at the end gets 4 points.", "Μαζεύεις {n} χαρτιά. Όποιος έχει τα περισσότερα στο τέλος παίρνει 4 πόντους."],
    declare: ["Pile these cards up for {n}. You hold that number, so you can take them all next time, if nobody is quicker.", "Βάλε αυτά τα χαρτιά μαζί για {n}. Έχεις αυτόν τον αριθμό στο χέρι, άρα την επόμενη φορά τα παίρνεις όλα, αν δεν προλάβει άλλος."],
    lay: ["You can't take anything. This card gives the next player the least.", "Δεν μπορείς να πάρεις τίποτα. Αυτό το χαρτί δίνει τα λιγότερα στον επόμενο."],
    layPicture: ["Pictures don't add up with anything, so only the same picture can take it.", "Οι φιγούρες δεν αθροίζονται, άρα το παίρνει μόνο η ίδια φιγούρα."],
    wait: ["You could take something, but this way you should end up with more.", "Μπορείς να πάρεις κάτι, αλλά έτσι μάλλον θα κερδίσεις περισσότερα."],
  },
  rows: { xeris: ["Xeris", "Ξερές"], most: ["Most cards", "Περισσότερα χαρτιά"], aces: ["Aces", "Άσοι"], ten: ["10 of diamonds", "10 καρό"], two: ["2 of clubs", "2 σπαθί"] },
  notes: { left: ["The last {n} cards on the table went to whoever took last: {who}.", "Τα τελευταία χαρτιά στο τραπέζι ({n}) πήγαν σε όποιον πήρε τελευταίος: {who}."] },
  sort: byNumber,
  spread: {
    items: (v) => [...v.declared.map(({ id, cards, value }) => ({ id, cards, value })), ...v.loose.map((c) => ({ id: c, cards: [c] }))],
    used: (a) => (a.type === "lay" ? [] : a.items),
    last: (v) => v.last,
    step: (v) => v.played,
  },
  lessons: [
    {
      id: "take",
      title: { en: "Taking cards", el: "Πώς παίρνεις χαρτιά" },
      steps: [
        tell(["You get six cards, and four lie open on the table. A card takes cards with the same number, and also numbers that add up to it. All of them at once!", "Παίρνεις έξι χαρτιά, και τέσσερα μένουν ανοιχτά στο τραπέζι. Ένα χαρτί παίρνει όσα έχουν τον ίδιο αριθμό, αλλά και όσα αθροίζονται σε αυτόν. Όλα μαζί!"]),
        howMany(["You play a 9. How many cards from the table can you take?", "Παίζεις 9. Πόσα χαρτιά μπορείς να πάρεις από το τραπέζι;"], [2, 3, 5], Math.max(...moves(spot("9S", "9H 4D 5C 8H AS")).map((m) => (m.type === "take" ? m.items.length : 0))), ["Yes: the 9, then 4 + 5, and 8 + 1.", "Ναι: το 9, μετά 4 + 5, και 8 + 1."], ["The 9 itself, 4 + 5, and 8 + 1.", "Το ίδιο το 9, 4 + 5, και 8 + 1."], { trick: "9H 4D 5C 8H AS" }),
        choose(["Two kings lie on the table and you play a king. What do you get?", "Στο τραπέζι είναι δύο ρηγάδες και παίζεις ρήγα. Τι παίρνεις;"], [["One of them", "Τον έναν"], ["Both", "Και τους δύο"]], Math.max(...moves(spot("KS 2D", "KH KD")).map((m) => (m.type === "take" ? m.items.length : 0))) - 1, ["Right. A picture takes one equal picture, and it must take it.", "Σωστά. Η φιγούρα παίρνει μία ίδια, και είναι υποχρεωτικό."], ["Pictures are different: one for one.", "Οι φιγούρες διαφέρουν: μία για μία."], { trick: "KH KD" }),
      ],
    },
    {
      id: "declare",
      title: { en: "Declaring", el: "Η δήλωση" },
      steps: [
        tell(["You may also pile cards up for a number that you hold. With [3S 8S] in your hand and a 5 on the table, put the 3 on the 5 and declare 8. Next time you take both with your 8.", "Μπορείς και να ενώσεις χαρτιά για έναν αριθμό που κρατάς. Με [3S 8S] στο χέρι κι ένα 5 στο τραπέζι, βάλε το 3 πάνω στο 5 και δήλωσε 8. Την επόμενη φορά τα παίρνεις με το 8 σου."]),
        pickAll(["A 5 lies on the table. Which card can you use to declare something now?", "Στο τραπέζι είναι ένα 5. Με ποιο χαρτί μπορείς να δηλώσεις τώρα;"], "4S 9S KC 7D", (c) => can("declare", c, spot("4S 9S KC 7D", "5H")), ["Yes: 4 on 5 makes 9, and you hold a 9.", "Ναι: 4 πάνω στο 5 κάνει 9, κι έχεις 9 στο χέρι."], ["The sum must be a card that stays in your hand.", "Το άθροισμα πρέπει να είναι χαρτί που μένει στο χέρι σου."], { trick: "5H" }),
        choose(["The others declared 6. You hold a 2 and an 8. What can you do?", "Οι άλλοι δήλωσαν 6. Έχεις ένα 2 κι ένα 8. Τι μπορείς να κάνεις;"], [["Nothing, it is theirs", "Τίποτα, είναι δικά τους"], ["Raise it to 8", "Να την ανεβάσεις στο 8"]], can("declare", "2S", spot("2S 8S", "", [{ id: "d1", cards: cards("4H 2D"), value: 6, group: false, seat: 1 }])) ? 1 : 0, ["Yes! A simple declaration can be raised by the other side. One made of several sums can't.", "Ναι! Μια απλή δήλωση την ανεβάζουν οι αντίπαλοι. Όταν έχει πολλά αθροίσματα, δεν ανεβαίνει."], ["Put your 2 on it, and it becomes 8. You hold the 8.", "Βάλε πάνω το 2 και γίνεται 8. Το 8 το έχεις."]),
        tell(["Once you have declared, you must keep your word. Until your pile is gone, you may only take cards or add to it, never just lay a card down.", "Αφού δηλώσεις, κρατάς τον λόγο σου. Όσο η δήλωσή σου μένει στο τραπέζι, μόνο παίρνεις ή προσθέτεις σε αυτήν, δεν αφήνεις χαρτί κάτω."]),
      ],
    },
    {
      id: "points",
      title: { en: "Xeri and points", el: "Ξερή και πόντοι" },
      steps: [
        tell(["Take everything that lies on the table with one card, and it's a xeri: 10 points. So be careful with leaving few cards.", "Πάρε με ένα χαρτί ό,τι υπάρχει στο τραπέζι, και κάνεις ξερή: 10 πόντοι. Γι' αυτό πρόσεχε όταν μένουν λίγα χαρτιά."]),
        pickAll(["Which of these cards bring points by themselves?", "Ποια από αυτά τα χαρτιά δίνουν μόνα τους πόντους;"], "AH TD TS 2C KC", (c) => count([[c], []], [0, 0]).some((r) => r.key !== "most" && r.values[0]! > 0), ["Right: aces, the 10 of diamonds and the 2 of clubs.", "Σωστά: οι άσοι, το 10 καρό και το 2 σπαθί."], ["Every ace, one of the tens, and one of the twos.", "Κάθε άσος, ένα από τα δεκάρια, κι ένα από τα δυάρια."]),
      ],
    },
  ],
};
