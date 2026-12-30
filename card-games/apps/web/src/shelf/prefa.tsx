import { type Action, type View as Extra, DUTIES, tricksOf, trumpOf, worthOf } from "@cards/prefa";
import { following, winnerOf } from "@cards/kit";
import { type Pair, type Spec, type View, bySuit, suitWord, tricksWord } from "./spec.ts";
import { cards, choose, howMany, pickAll, tell } from "./lesson-kit.ts";

type V = View<Extra>;
const table = (text: string) => cards(text).map((card, seat) => ({ seat, card }));
const contractWord = (c: number): Pair => {
  const [en, el] = suitWord(trumpOf(c));
  return [`${tricksOf(c)} ${en}`, `${tricksOf(c)} ${el}`];
};

export const prefa: Spec<V, Action> = {
  id: "prefa",
  title: ["Prefa", "Πρέφα"],
  asked: "πρέφα",
  tagline: ["Three players, ten tricks. One buys, and the other two try to stop them.", "Τρεις παίκτες, δέκα μπάζες. Ένας αγοράζει και οι άλλοι δύο τον σταματούν."],
  hero: ["7D", "AC", "KC", "QC"],
  seats: [3],
  pairs: false,
  option: { key: "kasa", label: ["Each puts into the pot", "Κάσα για τον καθένα"], values: [[10, ["100", "100"]], [5, ["50, short", "50, σύντομο"]], [30, ["300, long", "300, μεγάλο"]]] },
  counts: [
    [["Contracts from 6 to 10 tricks", "Αγορές από 6 ως 10 μπάζες"], ["In spades, clubs, diamonds, hearts or no trumps", "Σε μπαστούνι, σπαθί, καρό, κούπα ή άχροα"]],
    [["6 spades up to 6 no trumps", "6 μπαστούνι ως 6 άχροα"], ["2, 3, 4, 5 and 6 for each trick", "2, 3, 4, 5 και 6 για κάθε μπάζα"]],
    [["7 to 10 tricks", "7 ως 10 μπάζες"], ["7 to 10 for each trick", "7 ως 10 για κάθε μπάζα"]],
    [["A contract you make", "Αγορά που βγαίνει"], ["Ten times its worth, out of the pot", "Δέκα φορές την αξία της, από την κάσα"]],
    [["One trick short", "Μία μπάζα λιγότερη"], ["You pay the pot and the defenders", "Πληρώνεις την κάσα και τους αμυνόμενους"]],
    [["Two or more short", "Δύο ή περισσότερες"], ["You pay double", "Πληρώνεις διπλά"]],
    [["The end", "Το τέλος"], ["When the pot is empty, or after 40 hands", "Όταν αδειάσει η κάσα, ή μετά από 40 παρτίδες"]],
  ],
  about(v) {
    const pot: Pair = [`Pot ${v.pot * 10}`, `Κάσα ${v.pot * 10}`];
    const shown = v.contract ?? v.bid?.contract ?? null;
    if (shown === null) return [`${pot[0]} · ${v.thrownIn ? "everyone passed: new cards" : "nobody has bid yet"}`, `${pot[1]} · ${v.thrownIn ? "πάσο όλοι: νέα χαρτιά" : "δεν μίλησε κανείς ακόμη"}`];
    const [en, el] = contractWord(shown);
    return [`${pot[0]} · ${v.contract === null ? "highest bid" : "contract"} ${en}`, `${pot[1]} · ${v.contract === null ? "ψηλότερα" : "αγορά"} ${el}`];
  },
  note(v, s) {
    if (v.phase !== "playing" && v.phase !== "handOver" && v.phase !== "gameOver") return v.bid?.seat === s ? ["buying", "αγοράζει"] : ["–", "–"];
    const won = v.tricksWon[s]!;
    const need = v.bid?.seat === s ? tricksOf(v.contract!) : v.duties?.[(s - v.bid!.seat + 2) % 3];
    return need !== undefined && need !== null ? [`${won} of ${need}`, `${won} από ${need}`] : tricksWord(won);
  },
  says(v, seat) {
    if (v.phase === "bidding") return v.passed.includes(seat) ? ["Pass", "Πάσο"] : v.bid?.seat === seat ? contractWord(v.bid.contract) : null;
    if (v.tricksWon.some((n) => n > 0) || v.trick.length > 1) return null;
    if (v.bid?.seat === seat && v.contract !== null) return contractWord(v.contract);
    if (v.caller === seat) return ["Together!", "Μαζί!"];
    const answer = v.answers[seat];
    return answer === true ? ["I play", "Παίζω"] : answer === false ? ["I don't play", "Δεν παίζω"] : null;
  },
  ask(v) {
    switch (v.phase) {
      case "bidding": return ["Your turn to bid", "Σειρά σου να μιλήσεις"];
      case "discarding": return v.discards.length === 0 ? ["You bought. Put two cards away", "Αγόρασες. Πέτα δύο χαρτιά"] : ["Put one more card away", "Πέτα ένα ακόμη χαρτί"];
      case "naming": return ["Name your contract", "Πες την αγορά σου"];
      case "answering": return ["Do you play against it?", "Παίζεις εναντίον;"];
      case "calling": return ["The other doesn't play. Call them in?", "Ο άλλος δεν παίζει. Τον παίρνεις μαζί;"];
      default: return null;
    }
  },
  news: (v) => (v.phase === "playing" && v.contract !== null ? { id: `${v.deal} play`, title: contractWord(v.contract), seat: v.bid!.seat } : null),
  move(a) {
    switch (a.type) {
      case "pass": return ["Pass", "Πάσο"];
      case "in": return ["I play", "Παίζω"];
      case "out": return ["I don't", "Δεν παίζω"];
      case "alone": return ["Alone", "Μόνος"];
      case "together": return ["Together", "Μαζί"];
      case "bid":
      case "name": return contractWord(a.contract);
      case "discard": return [`Put away [${a.card}]`, `Πέτα [${a.card}]`];
      case "play": return [`Play [${a.card}]`, `Παίξε [${a.card}]`];
    }
  },
  bid: (a) => (a.type === "bid" || a.type === "name" ? { level: tricksOf(a.contract), suit: trumpOf(a.contract) ?? "N" } : null),
  why: {
    only: ["It is the only thing you may do.", "Είναι το μόνο που επιτρέπεται."],
    bid: ["You can hope for about {n} tricks in {suit}, and two more cards come from the table.", "Μπορείς να ελπίζεις σε περίπου {n} μπάζες σε {suit}, και έρχονται άλλα δύο χαρτιά από κάτω."],
    pass: ["Your hand is not worth enough tricks for the next step.", "Το χέρι σου δεν δίνει αρκετές μπάζες για το επόμενο σκαλί."],
    name: ["With this hand, {n} tricks in {suit} is what you can expect to make.", "Με αυτό το χέρι, {n} μπάζες σε {suit} είναι ό,τι μπορείς να περιμένεις."],
    discard: ["This card takes no trick for you.", "Αυτό το χαρτί δεν σου δίνει μπάζα."],
    in: ["You can count on about {n} tricks, enough for your share.", "Μπορείς να υπολογίζεις σε περίπου {n} μπάζες, αρκετές για το μερίδιό σου."],
    out: ["You can count on about {n} tricks. If you play and make too few, you pay.", "Μπορείς να υπολογίζεις σε περίπου {n} μπάζες. Αν παίξεις και κάνεις λίγες, πληρώνεις."],
    alone: ["You have what you owe by yourself. Then you play alone against the buyer.", "Κάνεις μόνος σου όσες χρωστάς. Τότε παίζεις μόνο εσύ απέναντι στον αγοραστή."],
    together: ["With the other hand on your side, the buyer is easier to stop. But you answer for both.", "Με τον άλλον μαζί, ο αγοραστής σταματάει πιο εύκολα. Απαντάς όμως και για τους δύο."],
    leadTrump: ["Trumps first: they take away the trumps of the others.", "Πρώτα τα κόζια: βγάζουν τα κόζια των άλλων."],
    leadHigh: ["A strong card that has a good chance of taking the trick.", "Δυνατό χαρτί με καλές πιθανότητες για την μπάζα."],
    leadLow: ["A low card. Keep the strong ones for later.", "Μικρό χαρτί. Κράτα τα δυνατά για αργότερα."],
    partner: ["The other defender is taking this trick already. Save your good cards.", "Την μπάζα την παίρνει ήδη ο άλλος αμυνόμενος. Φύλαξε τα καλά σου."],
    cheap: ["You can't take this trick, so play your least useful card.", "Αυτή την μπάζα δεν την παίρνεις, άρα παίξε το πιο άχρηστο."],
    ruff: ["You have none of the suit that was led, so a trump takes it.", "Δεν έχεις το φύλλο που βγήκε, άρα κόβεις με κόζι."],
    win: ["With this card you are ahead in the trick.", "Με αυτό το χαρτί περνάς μπροστά."],
  },
  rows: { tricks: ["Tricks", "Μπάζες"] },
  notes: {
    unplayed: ["{who}: nobody played against it.", "{who}: δεν έπαιξε κανείς εναντίον."],
    made: ["{who}: made the contract.", "{who}: η αγορά βγήκε."],
    in: ["{who}: one trick short, and pays.", "{who}: μπήκε μέσα για μία μπάζα, και πληρώνει."],
    solo: ["{who}: two or more tricks short, and pays double.", "{who}: μπήκε μέσα σόλο, και πληρώνει διπλά."],
    defenceIn: ["{who}: made the contract, and the defence made too few tricks and pays.", "{who}: η αγορά βγήκε, και η άμυνα έκανε λίγες μπάζες και πληρώνει."],
  },
  noteText(note) {
    const [en, el] = contractWord(note.n!);
    const [a, b] = prefa.notes[note.key]!;
    return [a.replace("{who}", `{who}, ${en}`), b.replace("{who}", `{who}, ${el}`)];
  },
  sort: (hand, v) => bySuit(hand, v.contract !== null ? trumpOf(v.contract) : v.bid?.seat === v.seat ? trumpOf(v.bid.contract) : null),
  tricks: { of: (v) => v, winner: (trick, v) => winnerOf(trick, trumpOf(v.contract!)).seat },
  Middle: ({ view, words }) => (view.contract === null ? <p class="middle-note big"><b>{view.pot * 10}</b><small>{words(["in the pot", "στην κάσα"])}</small></p> : null),
  lessons: [
    {
      id: "buy",
      title: { en: "Buying", el: "Η αγορά" },
      steps: [
        tell(["Three play, each alone, with ten cards from 7 to ace. Two cards stay on the table. Everyone starts by putting points into a pot, and the buyer tries to win them back.", "Παίζουν τρεις, ο καθένας μόνος, με δέκα χαρτιά από 7 ως άσο. Δύο μένουν κάτω. Όλοι βάζουν πόντους στην κάσα, και όποιος αγοράζει προσπαθεί να τους κερδίσει."]),
        choose(["Bids climb step by step: 6 spades, 6 clubs, 6 diamonds, 6 hearts, 6 no trumps, then 7 spades. Somebody bid 6 hearts. What comes next?", "Οι αγορές ανεβαίνουν σκαλί σκαλί: 6 μπαστούνι, 6 σπαθί, 6 καρό, 6 κούπα, 6 άχροα, μετά 7 μπαστούνι. Κάποιος είπε 6 κούπα. Τι έρχεται μετά;"], [contractWord(4), contractWord(5)], 0, ["Right. And whoever spoke earlier may hold the same bid instead of going higher.", "Σωστά. Και όποιος μιλούσε πριν μπορεί να κρατήσει την ίδια αγορά αντί να ανέβει."], ["No trumps comes right after hearts.", "Μετά την κούπα έρχονται τα άχροα."]),
        choose(["You bought. What now?", "Αγόρασες. Και τώρα;"], [["You take the two cards and throw two", "Παίρνεις τα δύο χαρτιά και πετάς δύο"], ["You play at once", "Παίζεις αμέσως"]], 0, ["Yes. Then you name your contract, at least as high as your bid.", "Ναι. Μετά λες την αγορά σου, τουλάχιστον όσο ψηλά μίλησες."], ["First the two cards from the table are yours.", "Πρώτα παίρνεις τα δύο χαρτιά από κάτω."]),
      ],
    },
    {
      id: "defend",
      title: { en: "Playing against the buyer", el: "Η άμυνα" },
      steps: [
        tell(["The other two say whether they play. If neither does, the buyer is paid without a card being played. If only one plays, that one may call the other in, and then answers for both.", "Οι άλλοι δύο λένε αν παίζουν. Αν δεν παίξει κανείς, ο αγοραστής πληρώνεται χωρίς να πέσει χαρτί. Αν παίξει μόνο ένας, μπορεί να πάρει μαζί και τον άλλον, και τότε απαντάει και για τους δύο."]),
        howMany(["The contract is 6 tricks and both defenders play. How many must each of them make?", "Η αγορά είναι 6 μπάζες και παίζουν και οι δύο. Πόσες πρέπει να κάνει ο καθένας;"], [1, 2, 3], DUTIES[6]![0], ["Right: two each. Against 7 it is two and one, against 8 one each.", "Σωστά: από δύο. Στις 7 είναι δύο και μία, στις 8 από μία."], ["There are ten tricks, and together they need four.", "Οι μπάζες είναι δέκα, και μαζί χρειάζονται τέσσερις."]),
        pickAll(["Follow suit, and without the suit you must play a trump. Diamonds are trumps. Which cards may you play?", "Ακολουθείς το φύλλο, κι αν δεν το έχεις πρέπει να κόψεις. Κόζι είναι το καρό. Ποια επιτρέπονται;"], "7D KD AC 9H", (c) => following(cards("7D KD AC 9H"), table("AS"), "D", true).includes(c), ["Yes. You have no spades, so it must be a trump.", "Ναι. Δεν έχεις μπαστούνι, άρα κόζι."], ["You have no spades. Then a trump must be played.", "Δεν έχεις μπαστούνι. Τότε πρέπει να ρίξεις κόζι."], { trick: "AS", trump: "D" }),
        howMany(["You make 6 hearts. Each trick is worth 5. What comes out of the pot?", "Βγάζεις 6 κούπα. Κάθε μπάζα αξίζει 5. Πόσα παίρνεις από την κάσα;"], [30, 50, 60], 10 * worthOf(3), ["Right, ten times the worth. The defenders get 5 from you for each of their tricks.", "Σωστά, δέκα φορές την αξία. Οι αμυνόμενοι παίρνουν από εσένα 5 για κάθε μπάζα τους."], ["It is ten times the worth of the contract.", "Είναι δέκα φορές η αξία της αγοράς."]),
      ],
    },
  ],
};
