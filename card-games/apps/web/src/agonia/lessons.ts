import { type Card, type Suit, fits, isSpecial, suitOf, worth } from "@cards/agonia";
import type { Lesson as AnyLesson, Text } from "../lesson.ts";

type Lesson = AnyLesson<Card>;

const cards = (text: string) => text.split(" ") as Card[];

// The engine answers the exercises, so a lesson cannot teach a rule the game does not have.
const fitting = (hand: string, top: Card, { suit = suitOf(top), due = 0 }: { suit?: Suit; due?: number } = {}) => ({
  hand: cards(hand),
  trick: [top],
  right: (card: Card) => fits(card, { top, suit, due }, cards(hand).length),
});
const amounts = (values: number[], right: number) => ({
  options: values.map((n): Text => ({ en: `${n}`, el: `${n}` })),
  right: values.indexOf(right),
});
const REST = "AH KC 7D";

export const LESSONS: Lesson[] = [
  {
    id: "fit",
    title: { en: "Match and get rid", el: "Ταίριαξε και ξεφορτώσου" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "You get 7 cards. The goal is to get rid of them all before the others do. In turn, everyone puts one card on the pile.",
          el: "Παίρνεις 7 χαρτιά. Στόχος είναι να τα ξεφορτωθείς όλα πριν από τους άλλους. Με τη σειρά, ο καθένας ρίχνει ένα χαρτί στη στοίβα.",
        },
      },
      {
        kind: "pickAll",
        ...fitting("4H TS KD TC", "TH"),
        text: { en: "Your card must have the same suit as the top card, or the same rank. Which ones fit?", el: "Το χαρτί σου πρέπει να έχει ίδιο χρώμα με το πάνω, ή ίδιο αριθμό. Ποια ταιριάζουν;" },
        good: { en: "Yes: a heart, and the two other tens.", el: "Ναι: μία κούπα και τα δύο άλλα δεκάρια." },
        bad: { en: "Look for hearts and for tens.", el: "Ψάξε κούπες και δεκάρια." },
      },
      {
        kind: "choose",
        cards: cards("QS"),
        options: [
          { en: "Draw one card", el: "Τραβάς ένα χαρτί" },
          { en: "Pass at once", el: "Πας αμέσως πάσο" },
        ],
        right: 0,
        text: { en: "The queen of spades is on top and you have no spade and no queen. What do you do?", el: "Πάνω είναι η ντάμα μπαστούνι και δεν έχεις ούτε μπαστούνι ούτε ντάμα. Τι κάνεις;" },
        good: { en: "Right. If a card fits now, you may play it. If not, you pass.", el: "Σωστά. Αν τώρα ταιριάζει κάποιο, μπορείς να το παίξεις. Αλλιώς πας πάσο." },
        bad: { en: "You can only pass after drawing a card.", el: "Πάσο πας μόνο αφού τραβήξεις ένα χαρτί." },
      },
    ],
  },
  {
    id: "seven",
    title: { en: "The 7 hurts", el: "Το 7 πονάει" },
    steps: [
      {
        kind: "pick",
        from: "hand",
        ...fitting("7C 4H AS KH", "7H", { due: 2 }),
        text: { en: "The player before you plays a 7. You must draw 2 cards, unless you have the right answer. Which card is it?", el: "Ο προηγούμενος έπαιξε 7. Πρέπει να τραβήξεις 2 χαρτιά, εκτός αν έχεις την κατάλληλη απάντηση. Ποιο χαρτί είναι;" },
        good: { en: "Yes! Only a 7 answers a 7.", el: "Ναι! Στο 7 απαντάει μόνο 7." },
        bad: { en: "Not even an ace helps here. Only a 7 does.", el: "Εδώ δεν βοηθάει ούτε ο άσος. Μόνο ένα 7." },
      },
      {
        kind: "choose",
        cards: cards("7H 7C"),
        ...amounts([2, 4, 6], 2 * 2),
        text: { en: "Two 7s in a row, and the next player has none. How many cards do they draw?", el: "Δύο 7 στη σειρά και ο επόμενος δεν έχει. Πόσα χαρτιά τραβάει;" },
        good: { en: "Right, 2 for each 7. After that they still take their normal turn.", el: "Σωστά, 2 για κάθε 7. Μετά παίζει κανονικά τη σειρά του." },
        bad: { en: "Every 7 adds 2 cards.", el: "Κάθε 7 προσθέτει 2 χαρτιά." },
      },
    ],
  },
  {
    id: "again",
    title: { en: "8 and 9", el: "Το 8 και το 9" },
    steps: [
      {
        kind: "tell",
        cards: cards("8H 9S"),
        text: {
          en: "After an 8 you play again. A 9 makes the next player miss a turn. When only two play, that means you go again too.",
          el: "Μετά από 8 ξαναπαίζεις. Με 9 ο επόμενος χάνει τη σειρά του. Όταν παίζετε δύο, αυτό σημαίνει ότι ξαναπαίζεις εσύ.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        ...fitting("KD 5C 8C JS", "8D", { suit: "D" }),
        right: (card) => card === "8C",
        text: { en: "You have just played the 8 of diamonds and must go on. Which card lets you play yet again?", el: "Μόλις έπαιξες 8 καρό και πρέπει να συνεχίσεις. Ποιο χαρτί σε αφήνει να ξαναπαίξεις κι άλλη φορά;" },
        good: { en: "Yes, 8 on 8. After it the 5 of clubs fits as well.", el: "Ναι, 8 πάνω σε 8. Μετά ταιριάζει και το 5 σπαθί." },
        bad: { en: "Look for another 8. It fits, because the rank is the same.", el: "Ψάξε άλλο 8. Ταιριάζει, γιατί είναι ίδιος αριθμός." },
      },
    ],
  },
  {
    id: "ace",
    title: { en: "The ace chooses", el: "Ο άσος διαλέγει" },
    steps: [
      {
        kind: "choose",
        cards: cards("KH 9H 4H 5S"),
        options: [{ en: "{S}", el: "{S}" }, { en: "{H}", el: "{H}" }, { en: "{C}", el: "{C}" }],
        right: 1,
        text: { en: "An ace fits on any suit, and you choose which one comes next. These cards stay in your hand. What do you choose?", el: "Ο άσος μπαίνει πάνω σε κάθε χρώμα και εσύ διαλέγεις ποιο ακολουθεί. Αυτά τα χαρτιά σου μένουν. Τι διαλέγεις;" },
        good: { en: "Right. Choose the suit you hold most of.", el: "Σωστά. Διάλεξε το χρώμα που έχεις πιο πολύ." },
        bad: { en: "Which suit do you hold most of?", el: "Ποιο χρώμα έχεις πιο πολύ;" },
      },
      {
        kind: "pickAll",
        ...fitting("AC 5D 5S QD", "AH", { suit: "D" }),
        text: { en: "Someone played an ace and asked for diamonds {D}. Which cards may you play?", el: "Κάποιος έπαιξε άσο και ζήτησε καρό {D}. Ποια χαρτιά μπορείς να παίξεις;" },
        good: { en: "Yes, only diamonds. An ace never goes on an ace.", el: "Ναι, μόνο καρό. Άσος πάνω σε άσο δεν μπαίνει ποτέ." },
        bad: { en: "Only the suit that was asked for. An ace never goes on an ace.", el: "Μόνο το χρώμα που ζητήθηκε. Άσος πάνω σε άσο δεν μπαίνει ποτέ." },
      },
    ],
  },
  {
    id: "last",
    title: { en: "The last card", el: "Το τελευταίο χαρτί" },
    steps: [
      {
        kind: "pick",
        from: "hand",
        hand: cards("8S 6S"),
        trick: cards("KS"),
        // The card that stays must be one I can finish with.
        right: (card) => cards("8S 6S").some((other) => other !== card && !isSpecial(other)),
        text: { en: "You can't finish with a 7, 8, 9 or ace. You have two cards left. Which one do you play first?", el: "Δεν τελειώνεις με 7, 8, 9 ή άσο. Σου μένουν δύο χαρτιά. Ποιο παίζεις πρώτα;" },
        good: { en: "Yes! You play again after the 8, and the 6 wins the round.", el: "Ναι! Μετά το 8 ξαναπαίζεις, και με το 6 κερδίζεις τον γύρο." },
        bad: { en: "Then the 8 would be your last card, and you couldn't finish with it.", el: "Τότε θα σου έμενε το 8, και με αυτό δεν τελειώνεις." },
      },
      {
        kind: "choose",
        cards: cards(REST),
        ...amounts([18, 21, 28], worth(cards(REST))),
        text: { en: "Someone else finishes and these are still in your hand. An ace costs 11, a picture 10, the others their number. How many points do you get?", el: "Κάποιος άλλος τελείωσε και σου έμειναν αυτά. Ο άσος κοστίζει 11, οι φιγούρες 10, τα άλλα τον αριθμό τους. Πόσους πόντους παίρνεις;" },
        good: { en: "Right, and points are bad here.", el: "Σωστά, και εδώ οι πόντοι είναι κακό πράγμα." },
        bad: { en: "11 for the ace, 10 for the king and 7.", el: "11 ο άσος, 10 ο ρήγας και 7." },
      },
      {
        kind: "tell",
        text: {
          en: "When somebody reaches 100 points, the game ends and the fewest points win. So get rid of high cards early. If you are stuck, ask for a hint.",
          el: "Όταν κάποιος φτάσει τους 100 πόντους, το παιχνίδι τελειώνει και κερδίζουν οι λιγότεροι πόντοι. Γι' αυτό διώξε νωρίς τα ακριβά χαρτιά. Αν κολλήσεις, ζήτα βοήθεια.",
        },
      },
    ],
  },
];
