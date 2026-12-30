import {
  type Card,
  type Play,
  type Suit,
  cardPoints,
  findDeclarations,
  legalCards,
  trickWinner,
} from "@cards/pilotta";
import type { Language } from "../strings.ts";

/** {S} {H} {D} {C} in a text become suit marks. */
export type Text = Record<Language, string>;

interface Scene {
  text: Text;
  /** Cards on the table, in playing order, and who plays next is you. */
  trick?: Card[];
  trump?: Suit;
}

export type Step =
  | (Scene & { kind: "tell"; cards?: Card[] })
  /** Tap the one right card, in the trick or in your hand. */
  | (Scene & { kind: "pick"; from: "trick" | "hand"; hand?: Card[]; right: (card: Card) => boolean; good: Text; bad: Text })
  /** Tap every card that fits, then check. */
  | (Scene & { kind: "pickAll"; hand: Card[]; right: (card: Card) => boolean; good: Text; bad: Text })
  | (Scene & { kind: "choose"; cards?: Card[]; options: Text[]; right: number; good: Text; bad: Text });

export interface Lesson {
  id: string;
  title: Text;
  steps: Step[];
}

const cards = (text: string) => text.split(" ") as Card[];
const both = (text: string): Text => ({ en: text, el: text });

/** Seats the trick so that you, seat 0, are next to play. */
export const seated = (trick: Card[]): Play[] =>
  trick.map((card, i) => ({ seat: ((4 - trick.length + i) % 4) as Play["seat"], card }));

// The engine answers the exercises, so a lesson cannot teach a rule the game does not have.
const wins = (trick: Card[], trump: Suit) => (card: Card) => {
  const plays = seated(trick);
  return plays.find((p) => p.seat === trickWinner(plays, trump))!.card === card;
};
const allowed = (hand: Card[], trick: Card[], trump: Suit) => (card: Card) => legalCards(hand, seated(trick), trump).includes(card);
const most = (hand: Card[], trump: Suit) => (card: Card) => cardPoints(card, trump) === Math.max(...hand.map((c) => cardPoints(c, trump)));
const least = (hand: Card[], trump: Suit) => (card: Card) => cardPoints(card, trump) === Math.min(...hand.map((c) => cardPoints(c, trump)));
const declared = (hand: Card[]) => {
  const list = findDeclarations(hand).flatMap((d) => d.cards);
  return (card: Card) => list.includes(card);
};

const trickQuestion = (text: string, trump: Suit) => ({ trick: cards(text), trump, from: "trick" as const, right: wins(cards(text), trump) });
const mayPlay = (hand: string, trick: string, trump: Suit) => ({
  hand: cards(hand),
  trick: cards(trick),
  trump,
  right: allowed(cards(hand), cards(trick), trump),
});

export const LESSONS: Lesson[] = [
  {
    id: "tricks",
    title: { en: "Winning a trick", el: "Πώς κερδίζεις μια μπάζα" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Four people play, two against two. Your partner sits opposite you. Everyone gets 8 cards and plays one at a time. Four cards make a trick.",
          el: "Παίζουν τέσσερις, δύο εναντίον δύο. Ο συμπαίκτης σου κάθεται απέναντί σου. Ο καθένας παίρνει 8 χαρτιά και παίζει ένα κάθε φορά. Τέσσερα χαρτιά κάνουν μια μπάζα.",
        },
      },
      {
        kind: "tell",
        cards: cards("AS TS KS QS JS 9S 8S 7S"),
        text: {
          en: "This is the order, strongest first. Look at the 10: only the ace beats it!",
          el: "Αυτή είναι η σειρά, από το πιο δυνατό. Πρόσεξε το 10: μόνο ο άσος το κερδίζει!",
        },
      },
      {
        kind: "pick",
        ...trickQuestion("KS QS TS 9S", "H"),
        text: { en: "Which card wins this trick? Tap it.", el: "Ποιο χαρτί κερδίζει την μπάζα; Πάτα το." },
        good: { en: "Yes! The 10 beats the king.", el: "Ναι! Το 10 κερδίζει τον ρήγα." },
        bad: { en: "Not that one. Remember where the 10 stands.", el: "Όχι αυτό. Θυμήσου πού βρίσκεται το 10." },
      },
      {
        kind: "pick",
        ...trickQuestion("8D AC JD 7D", "H"),
        text: {
          en: "The first card was a diamond {D}. Only diamonds can win now, unless someone trumps. Which card wins?",
          el: "Το πρώτο χαρτί ήταν καρό {D}. Τώρα κερδίζουν μόνο τα καρά, εκτός αν παιχτεί κόζι. Ποιο χαρτί κερδίζει;",
        },
        good: { en: "Right. The ace is the wrong suit, so it wins nothing.", el: "Σωστά. Ο άσος είναι άλλο φύλλο, άρα δεν κερδίζει τίποτα." },
        bad: { en: "Look for the best card of the suit that was played first.", el: "Βρες το πιο δυνατό χαρτί από το φύλλο που παίχτηκε πρώτο." },
      },
    ],
  },
  {
    id: "trumps",
    title: { en: "Trumps", el: "Το κόζι" },
    steps: [
      {
        kind: "tell",
        cards: cards("JH 9H AH TH KH QH 8H 7H"),
        trump: "H",
        text: {
          en: "One suit is trumps. In trumps the jack is best and the 9 comes second. Everything else keeps its order.",
          el: "Ένα φύλλο είναι κόζι. Στο κόζι ο βαλές είναι ο πιο δυνατός και μετά το 9. Τα υπόλοιπα μένουν στη σειρά τους.",
        },
      },
      {
        kind: "pick",
        ...trickQuestion("AS TS 7H KS", "H"),
        text: { en: "Hearts {H} are trumps. Which card wins?", el: "Κόζι είναι οι κούπες {H}. Ποιο χαρτί κερδίζει;" },
        good: { en: "Yes! Even the smallest trump beats an ace.", el: "Ναι! Ακόμα και το πιο μικρό κόζι κερδίζει τον άσο." },
        bad: { en: "Any trump beats any card of another suit.", el: "Κάθε κόζι κερδίζει κάθε χαρτί από άλλο φύλλο." },
      },
      {
        kind: "pick",
        ...trickQuestion("KH AH 9H TH", "H"),
        text: { en: "All trumps this time. Which one wins?", el: "Τώρα είναι όλα κόζια. Ποιο κερδίζει;" },
        good: { en: "Right. In trumps only the jack beats the 9.", el: "Σωστά. Στο κόζι μόνο ο βαλές κερδίζει το 9." },
        bad: { en: "In trumps the order starts jack, 9, ace.", el: "Στο κόζι η σειρά αρχίζει βαλές, 9, άσος." },
      },
    ],
  },
  {
    id: "allowed",
    title: { en: "What you may play", el: "Τι μπορείς να παίξεις" },
    steps: [
      {
        kind: "pickAll",
        ...mayPlay("AS 8S JH 9D", "KS", "H"),
        text: {
          en: "If you have the suit that was played first, you must play it. Tap every card you may play.",
          el: "Αν έχεις το φύλλο που παίχτηκε πρώτο, πρέπει να το παίξεις. Πάτα κάθε χαρτί που επιτρέπεται.",
        },
        good: { en: "Yes. Any spade {S} will do. You don't have to win.", el: "Ναι. Όποιο μπαστούνι {S} θέλεις. Δεν χρειάζεται να κερδίσεις." },
        bad: { en: "Spades {S} were played, and you have some.", el: "Παίχτηκε μπαστούνι {S} και έχεις." },
      },
      {
        kind: "pickAll",
        ...mayPlay("JH 8H 9D 7C", "KS", "H"),
        text: {
          en: "Now you have no spades {S}, and hearts {H} are trumps. If you have a trump, you must play one. Tap every card you may play.",
          el: "Τώρα δεν έχεις μπαστούνια {S} και κόζι είναι οι κούπες {H}. Αν έχεις κόζι, πρέπει να το παίξεις. Πάτα κάθε χαρτί που επιτρέπεται.",
        },
        good: { en: "Right. You must trump, even if your partner is winning.", el: "Σωστά. Πρέπει να κόψεις, ακόμα κι αν κερδίζει ο συμπαίκτης σου." },
        bad: { en: "You have no spades but you do have trumps.", el: "Δεν έχεις μπαστούνια, έχεις όμως κόζια." },
      },
      {
        kind: "pickAll",
        ...mayPlay("JH 9H 7H AS", "KS TH", "H"),
        text: {
          en: "Your hand has a spade {S}, and someone has already trumped. What may you play?",
          el: "Έχεις ένα μπαστούνι {S} και κάποιος έκοψε ήδη με κόζι. Τι επιτρέπεται να παίξεις;",
        },
        good: { en: "Yes. You follow suit first, whatever the others did.", el: "Ναι. Πρώτα ακολουθείς το φύλλο, ό,τι κι αν έκαναν οι άλλοι." },
        bad: { en: "Can you still play the suit that was played first?", el: "Μπορείς να παίξεις το φύλλο που παίχτηκε πρώτο;" },
      },
      {
        kind: "pickAll",
        ...mayPlay("JH 9H 7H AS", "AH", "H"),
        text: {
          en: "Trumps were played first. In trumps you must beat the best card if you can. Tap every card you may play.",
          el: "Παίχτηκε κόζι πρώτο. Στο κόζι πρέπει να παίξεις πιο δυνατό, αν μπορείς. Πάτα κάθε χαρτί που επιτρέπεται.",
        },
        good: { en: "Right. The jack and the 9 both beat the ace.", el: "Σωστά. Ο βαλές και το 9 κερδίζουν τον άσο." },
        bad: { en: "Which of your trumps are stronger than the ace?", el: "Ποια κόζια σου είναι πιο δυνατά από τον άσο;" },
      },
    ],
  },
  {
    id: "points",
    title: { en: "Counting points", el: "Οι πόντοι" },
    steps: [
      {
        kind: "tell",
        cards: cards("AS TS KS QS JS"),
        text: {
          en: "Tricks count for the points inside them: ace 11, ten 10, king 4, queen 3, jack 2. The 9, 8 and 7 are worth nothing.",
          el: "Στις μπάζες μετρούν οι πόντοι που έχουν μέσα: άσος 11, δέκα 10, ρήγας 4, ντάμα 3, βαλές 2. Το 9, το 8 και το 7 δεν αξίζουν τίποτα.",
        },
      },
      {
        kind: "tell",
        cards: cards("JH 9H"),
        trump: "H",
        text: {
          en: "In trumps the jack is worth 20 and the 9 is worth 14. The last trick adds 10. A whole hand has 162 points.",
          el: "Στο κόζι ο βαλές αξίζει 20 και το 9 αξίζει 14. Η τελευταία μπάζα δίνει άλλους 10. Όλη η παρτίδα έχει 162 πόντους.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        hand: cards("TS QS 7S"),
        trick: cards("AS 8S"),
        trump: "H",
        right: most(cards("TS QS 7S"), "H"),
        text: { en: "Your partner is winning with the ace. Give your team the most points.", el: "Ο συμπαίκτης σου κερδίζει με τον άσο. Δώσε στην ομάδα σου τους πιο πολλούς πόντους." },
        good: { en: "Yes! 10 more points for your team.", el: "Ναι! Άλλοι 10 πόντοι για την ομάδα σου." },
        bad: { en: "Which of these is worth the most?", el: "Ποιο από αυτά αξίζει πιο πολλά;" },
      },
      {
        kind: "pick",
        from: "hand",
        hand: cards("TS QS 7S"),
        trick: cards("AS"),
        trump: "H",
        right: least(cards("TS QS 7S"), "H"),
        text: { en: "Now the other team has the ace. Lose as little as you can.", el: "Τώρα τον άσο τον έχουν οι άλλοι. Χάσε όσο πιο λίγα μπορείς." },
        good: { en: "Right. Keep the 10 for a trick you can win.", el: "Σωστά. Κράτα το 10 για μπάζα που μπορείς να κερδίσεις." },
        bad: { en: "Those points would go to the other team.", el: "Αυτοί οι πόντοι θα πήγαιναν στους άλλους." },
      },
    ],
  },
  {
    id: "bidding",
    title: { en: "Bidding", el: "Το ποντάρισμα" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Before play, teams bid. “90 hearts” means: with hearts as trumps, my team will take at least 90 points. Bids start at 80 and go up in tens. The highest bid names the trumps.",
          el: "Πριν παίξουμε, ποντάρουμε. «90 κούπες» σημαίνει: με κόζι τις κούπες, η ομάδα μου θα πάρει τουλάχιστον 90 πόντους. Ξεκινά από 80 και ανεβαίνει ανά 10. Ο πιο ψηλός πόντος ορίζει το κόζι.",
        },
      },
      {
        kind: "choose",
        cards: cards("JH 9H TH 7H AS 8S KD 9C"),
        options: [both("{S}"), both("{H}"), both("{D}"), both("{C}")],
        right: 1,
        text: { en: "This is your hand. Which suit would you choose as trumps?", el: "Αυτά είναι τα χαρτιά σου. Ποιο κόζι θα διάλεγες;" },
        good: { en: "Yes! You have the jack and the 9, plus two more. The ace of spades helps too.", el: "Ναι! Έχεις τον βαλέ και το 9, και άλλα δύο. Βοηθά και ο άσος μπαστούνι." },
        bad: { en: "Look for a long suit with the jack and the 9.", el: "Ψάξε πολλά χαρτιά στο ίδιο φύλλο, με βαλέ και 9." },
      },
      {
        kind: "choose",
        cards: cards("9H 8H AS QS 9S KD 8D 7C"),
        options: [both("90 {H}"), both("100 {H}"), both("120 {H}")],
        right: 1,
        text: {
          en: "Your partner bids 80 {H}. Many players add 10 for the jack or 9 of trumps, and 10 for each ace in another suit. What would they bid with this hand?",
          el: "Ο συμπαίκτης σου λέει 80 {H}. Πολλοί προσθέτουν 10 για τον βαλέ ή το 9 στο κόζι, και 10 για κάθε άσο σε άλλο φύλλο. Τι θα έλεγαν με αυτά τα χαρτιά;",
        },
        good: { en: "Right: 80, plus 10 for the 9 {H}, plus 10 for the ace {S}.", el: "Σωστά: 80, και 10 για το 9 {H}, και 10 για τον άσο {S}." },
        bad: { en: "Count again: the 9 of trumps and one ace.", el: "Μέτρα ξανά: το 9 στο κόζι και ένας άσος." },
      },
      {
        kind: "tell",
        text: {
          en: "If you think the other team bid too high, you can close. Then the bid counts double. They can answer by reopening it, and then it counts four times.",
          el: "Αν νομίζεις ότι οι άλλοι πόνταραν πολλά, μπορείς να κλείσεις. Τότε ο πόντος μετρά διπλά. Μπορούν να απαντήσουν ανοίγοντας, και τότε μετρά τέσσερις φορές.",
        },
      },
    ],
  },
  {
    id: "declarations",
    title: { en: "Declarations and pilotta", el: "Δηλώσεις και πιλόττα" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Some cards give extra points if you declare them in the first trick. Three in a row in one suit: 20. Four in a row: 50. Five or more: 100. For this, the 10 sits in its normal place, between the jack and the 9.",
          el: "Μερικά χαρτιά δίνουν επιπλέον πόντους αν τα δηλώσεις στην πρώτη μπάζα. Τρία στη σειρά στο ίδιο φύλλο: 20. Τέσσερα: 50. Πέντε ή πιο πολλά: 100. Εδώ το 10 είναι στη συνηθισμένη του θέση, ανάμεσα στον βαλέ και το 9.",
        },
      },
      {
        kind: "pickAll",
        hand: cards("KS JS TS 9S 7S AD KD 8C"),
        right: declared(cards("KS JS TS 9S 7S AD KD 8C")),
        text: { en: "Find the three in a row and tap all three.", el: "Βρες τα τρία στη σειρά και πάτα και τα τρία." },
        good: { en: "Yes! Jack, 10, 9 {S}. That is 20 points.", el: "Ναι! Βαλές, 10, 9 {S}. Είναι 20 πόντοι." },
        bad: { en: "Same suit, no gaps: A K Q J 10 9 8 7.", el: "Ίδιο φύλλο, χωρίς κενά: A K Q J 10 9 8 7." },
      },
      {
        kind: "tell",
        cards: cards("JS JH JD JC"),
        text: {
          en: "Four of a kind is worth more: four jacks 200, four 9s 150, and four aces, tens, kings or queens 100. Only the team with the single best declaration scores. It then scores all of its own.",
          el: "Τα τέσσερα ίδια αξίζουν πιο πολλά: τέσσερις βαλέδες 200, τέσσερα εννιάρια 150, και τέσσερις άσοι, δεκάρια, ρήγες ή ντάμες 100. Μετρά μόνο η ομάδα με την πιο ψηλή δήλωση. Αυτή παίρνει όλες τις δικές της.",
        },
      },
      {
        kind: "pickAll",
        hand: cards("KH QH KS QD AH 8H 7C 9D"),
        trump: "H",
        right: (card) => card === "KH" || card === "QH",
        text: {
          en: "The king and queen of trumps in one hand are the pilotta: 20 points that nobody can cancel. Trumps are {H}. Tap the pilotta.",
          el: "Ο ρήγας και η ντάμα στο κόζι, στο ίδιο χέρι, είναι η πιλόττα: 20 πόντοι που κανείς δεν τους ακυρώνει. Κόζι είναι {H}. Πάτα την πιλόττα.",
        },
        good: { en: "That's it! The game says “pilotta” for you when you play them.", el: "Αυτή είναι! Το παιχνίδι λέει «πιλόττα» για σένα όταν τα παίζεις." },
        bad: { en: "King and queen, both in trumps {H}.", el: "Ρήγας και ντάμα, και οι δύο στο κόζι {H}." },
      },
    ],
  },
  {
    id: "scoring",
    title: { en: "Keeping score", el: "Το σκορ" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "The score is written in tens, so 100 is written as 10. If you make your bid, you write the bid plus the points you took. The other team writes the points it took.",
          el: "Το σκορ γράφεται σε δεκάδες, άρα το 100 γράφεται 10. Αν βγάλεις τον πόντο σου, γράφεις τον πόντο και όσα πήρες. Οι άλλοι γράφουν όσα πήραν αυτοί.",
        },
      },
      {
        kind: "choose",
        options: [both("11"), both("21"), both("16")],
        right: 1,
        text: { en: "You bid 100 and took 112 points. What do you write?", el: "Πόνταρες 100 και πήρες 112 πόντους. Τι γράφεις;" },
        good: { en: "Yes: 10 for the bid and 11 for the tricks.", el: "Ναι: 10 για τον πόντο και 11 για τις μπάζες." },
        bad: { en: "Add the bid (10) and the points you took (11).", el: "Πρόσθεσε τον πόντο (10) και όσα πήρες (11)." },
      },
      {
        kind: "choose",
        options: [
          { en: "We made it", el: "Το βγάλαμε" },
          { en: "We failed", el: "Μπήκαμε μέσα" },
        ],
        right: 1,
        text: { en: "You bid 100 and took 98 points, with no declarations. What happened?", el: "Πόνταρες 100 και πήρες 98 πόντους, χωρίς δηλώσεις. Τι έγινε;" },
        good: {
          en: "Right. 98 is not 100. You write 0 and the other team writes 26: your bid (10) and all the tricks (16).",
          el: "Σωστά. Το 98 δεν είναι 100. Γράφεις 0 και οι άλλοι γράφουν 26: τον πόντο σου (10) και όλες τις μπάζες (16).",
        },
        bad: { en: "The exact points must reach the bid. There is no rounding here.", el: "Οι ακριβείς πόντοι πρέπει να φτάσουν τον πόντο. Εδώ δεν στρογγυλεύουμε." },
      },
      {
        kind: "tell",
        text: {
          en: "The first team to reach the target, usually 301, wins. You know enough to play! Start with easy bots and tap Hint whenever you are stuck.",
          el: "Κερδίζει η ομάδα που φτάνει πρώτη στον στόχο, συνήθως 301. Ξέρεις αρκετά για να παίξεις! Ξεκίνα με εύκολα μποτ και πάτα «Βοήθεια» όποτε κολλήσεις.",
        },
      },
    ],
  },
];
