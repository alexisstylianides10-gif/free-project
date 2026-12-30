import { type Card, HANDS, type Kind, POINTS, type Play, type Suit, choices, trickPoints, winnerOf } from "@cards/king";
import type { Lesson as AnyLesson, Text } from "../lesson.ts";

type Lesson = AnyLesson<Card>;

const cards = (text: string) => text.split(" ") as Card[];
const plays = (text: string): Play[] => cards(text).map((card, seat) => ({ seat, card }));

// The engine answers the exercises, so a lesson cannot teach a rule the game does not have.
const wins = (trick: string, trump: Suit | null = null) => ({
  trick: cards(trick),
  ...(trump ? { trump } : {}),
  from: "trick" as const,
  right: (card: Card) => winnerOf(plays(trick), trump).card === card,
});
const mayPlay = (hand: string, trick: string, kind: Kind, trump: Suit | null = null) => ({
  hand: cards(hand),
  ...(trick ? { trick: cards(trick) } : {}),
  ...(trump ? { trump } : {}),
  right: (card: Card) => choices(cards(hand), trick ? plays(trick) : [], kind, trump).cards.includes(card),
});
const amounts = (values: number[], right: number) => ({
  options: values.map((n): Text => ({ en: `${n}`.replace("-", "−"), el: `${n}`.replace("-", "−") })),
  right: values.indexOf(right),
});
const COSTLY_TRICK = "5D KD KH JS";
const costHere = (kind: Kind) => trickPoints(plays(COSTLY_TRICK), kind, 5);

export const LESSONS: Lesson[] = [
  {
    id: "tricks",
    title: { en: "Winning a trick", el: "Πώς κερδίζεις μια μπάζα" },
    steps: [
      {
        kind: "tell",
        cards: cards("AS KS QS JS TS 9S"),
        text: {
          en: "Four people play, each alone, with 13 cards. The ace is highest, then king, queen, jack, 10, down to 2. Everyone plays one card, and those four cards are a trick.",
          el: "Παίζουν τέσσερις, ο καθένας μόνος του, με 13 χαρτιά. Πιο ψηλός είναι ο άσος, μετά ρήγας, ντάμα, βαλές, 10, ως το 2. Ο καθένας παίζει ένα χαρτί και αυτά τα τέσσερα κάνουν μια μπάζα.",
        },
      },
      {
        kind: "pick",
        ...wins("8D AC JD 3D"),
        text: { en: "A diamond {D} was played first. Which card wins the trick?", el: "Πρώτο παίχτηκε καρό {D}. Ποιο χαρτί κερδίζει την μπάζα;" },
        good: { en: "Right. Only the suit played first can win, so the ace of clubs wins nothing.", el: "Σωστά. Κερδίζει μόνο το φύλλο που παίχτηκε πρώτο, άρα ο άσος σπαθί δεν κερδίζει τίποτα." },
        bad: { en: "Look for the highest diamond.", el: "Βρες το πιο ψηλό καρό." },
      },
      {
        kind: "pickAll",
        ...mayPlay("KH 4H 9S 2C", "7H TH", "tricks"),
        text: { en: "A heart {H} was played first. Which cards may you play?", el: "Πρώτο παίχτηκε κούπα {H}. Ποια χαρτιά μπορείς να παίξεις;" },
        good: { en: "Yes. If you have the suit, you must follow it.", el: "Ναι. Αν έχεις το φύλλο, πρέπει να το ακολουθήσεις." },
        bad: { en: "You have hearts, so you must play one.", el: "Έχεις κούπες, άρα πρέπει να παίξεις κούπα." },
      },
    ],
  },
  {
    id: "dodge",
    title: { en: "Six hands to dodge", el: "Έξι παρτίδες που αποφεύγεις" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "In the first six hands, winning hurts. In turn, these cost points: every trick, every heart, every queen, every king and jack, the king of hearts, and the last two tricks.",
          el: "Στις πρώτες έξι παρτίδες το να κερδίζεις μπάζες κάνει ζημιά. Κοστίζουν με τη σειρά: κάθε μπάζα, κάθε κούπα, κάθε ντάμα, κάθε ρήγας και βαλές, ο ρήγας κούπα, και οι δύο τελευταίες μπάζες.",
        },
      },
      {
        kind: "choose",
        cards: cards(COSTLY_TRICK),
        ...amounts([-30, -90, -160], costHere("men")),
        text: { en: "The hand is “No kings or jacks”, −30 each. What does this trick cost its winner?", el: "Παίζουμε «Όχι ρηγάδες και βαλέδες», −30 ο καθένας. Πόσο κοστίζει αυτή η μπάζα σε όποιον την πάρει;" },
        good: { en: "Right: two kings and a jack.", el: "Σωστά: δύο ρηγάδες και ένας βαλές." },
        bad: { en: "Count the kings and the jack: there are three.", el: "Μέτρησε τους ρηγάδες και τον βαλέ: είναι τρεις." },
      },
      {
        kind: "choose",
        cards: cards(COSTLY_TRICK),
        ...amounts([-20, -60, -80], costHere("hearts")),
        text: { en: "And if the hand is “No hearts”, −20 each?", el: "Κι αν παίζουμε «Όχι κούπες», −20 η καθεμία;" },
        good: { en: "Yes, only one heart is in there.", el: "Ναι, έχει μέσα μόνο μία κούπα." },
        bad: { en: "Only the hearts count now, and there is just one.", el: "Τώρα μετράνε μόνο οι κούπες, και είναι μόνο μία." },
      },
      {
        kind: "pick",
        trick: cards("9C JC"),
        from: "hand",
        hand: cards("TC AC KC"),
        right: (card) => winnerOf([...plays("9C JC"), { seat: 2, card }], null).seat !== 2,
        text: { en: "You don't want this trick. Which card stays below the winner?", el: "Δεν θέλεις αυτή την μπάζα. Ποιο χαρτί μένει κάτω από αυτό που κερδίζει;" },
        good: { en: "Well done. The 10 is your highest card that still loses.", el: "Μπράβο. Το 10 είναι το πιο ψηλό σου χαρτί που δεν κερδίζει." },
        bad: { en: "That one would win. Stay below the jack.", el: "Αυτό θα κέρδιζε. Μείνε κάτω από τον βαλέ." },
      },
    ],
  },
  {
    id: "giving",
    title: { en: "Giving cards away", el: "Δίνεις στους άλλους" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "When you don't have the suit, you can hand a bad card to whoever wins the trick. In fact you have to: a card that costs points must go as soon as it can.",
          el: "Όταν δεν έχεις το φύλλο, δίνεις ένα κακό χαρτί σε όποιον κερδίζει την μπάζα. Και είναι υποχρεωτικό: το χαρτί που κοστίζει πρέπει να φύγει με την πρώτη ευκαιρία.",
        },
      },
      {
        kind: "pickAll",
        ...mayPlay("QS QH 5C AC", "KD 4D", "queens"),
        text: { en: "The hand is “No queens” and you have no diamonds. What may you play?", el: "Παίζουμε «Όχι ντάμες» και δεν έχεις καρό. Τι μπορείς να παίξεις;" },
        good: { en: "Yes, one of the queens. Goodbye, 50 points!", el: "Ναι, μία από τις ντάμες. Αντίο, 50 πόντοι!" },
        bad: { en: "You hold queens, so one of them must go.", el: "Έχεις ντάμες, άρα πρέπει να φύγει μία από αυτές." },
      },
      {
        kind: "pick",
        from: "hand",
        ...mayPlay("QD 3D 8D", "KD 2D", "queens"),
        text: { en: "“No queens” again. The king is already there. Which card must you play?", el: "Πάλι «Όχι ντάμες». Ο ρήγας έπεσε ήδη. Ποιο χαρτί πρέπει να παίξεις;" },
        good: { en: "Right. The king beats your queen, so she has to go now.", el: "Σωστά. Ο ρήγας κερδίζει την ντάμα σου, άρα πρέπει να φύγει τώρα." },
        bad: { en: "A higher card is there, so the queen can't stay in your hand.", el: "Υπάρχει πιο ψηλό χαρτί, άρα η ντάμα δεν μένει στο χέρι σου." },
      },
    ],
  },
  {
    id: "hearts",
    title: { en: "Hearts and the king", el: "Οι κούπες και ο ρήγας" },
    steps: [
      {
        kind: "tell",
        cards: cards("KH"),
        text: {
          en: "The king of hearts costs 160 points in his own hand. In “No hearts” and “No king of hearts” you can't start a trick with a heart unless you have nothing else.",
          el: "Ο ρήγας κούπα κοστίζει 160 πόντους στη δική του παρτίδα. Στο «Όχι κούπες» και στο «Όχι ρήγας κούπα» δεν ανοίγεις με κούπα, εκτός αν δεν έχεις τίποτε άλλο.",
        },
      },
      {
        kind: "pickAll",
        ...mayPlay("KH 2H 6S 9D", "", "king"),
        text: { en: "The hand is “No king of hearts” and you start the trick. What may you play?", el: "Παίζουμε «Όχι ρήγας κούπα» και ανοίγεις εσύ. Τι μπορείς να παίξεις;" },
        good: { en: "Right, anything but hearts.", el: "Σωστά, όλα εκτός από κούπες." },
        bad: { en: "No hearts to start with, not even the 2.", el: "Δεν ανοίγεις με κούπα, ούτε με το 2." },
      },
      {
        kind: "choose",
        options: [{ en: "Yes", el: "Ναι" }, { en: "No", el: "Όχι" }],
        cards: cards("KH QH 7H"),
        right: choices(cards("KH QH 7H"), [], "king", null).cards.includes("QH") ? 0 : 1,
        text: { en: "Same hand, but these are your last three cards and you start. May you play a heart?", el: "Ίδια παρτίδα, αλλά αυτά είναι τα τρία τελευταία σου χαρτιά και ανοίγεις εσύ. Παίζεις κούπα;" },
        good: { en: "Yes. You have nothing else, so it's allowed.", el: "Ναι. Δεν έχεις τίποτε άλλο, άρα επιτρέπεται." },
        bad: { en: "You can: there is no other suit in your hand.", el: "Κι όμως μπορείς: δεν έχεις άλλο φύλλο στο χέρι σου." },
      },
    ],
  },
  {
    id: "trumps",
    title: { en: "Four hands with trumps", el: "Τέσσερις παρτίδες με κόζι" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Then it turns around: every trick brings 25 points. Each player chooses the trump suit once, and starts that hand.",
          el: "Μετά αλλάζουν όλα: κάθε μπάζα δίνει 25 πόντους. Ο καθένας διαλέγει κόζι μία φορά και ανοίγει εκείνη την παρτίδα.",
        },
      },
      {
        kind: "pick",
        ...wins("AS KS 3H 9S", "H"),
        text: { en: "Hearts {H} are trumps. Which card wins?", el: "Κόζι είναι οι κούπες {H}. Ποιο χαρτί κερδίζει;" },
        good: { en: "Yes! Even a small trump beats an ace.", el: "Ναι! Ακόμα κι ένα μικρό κόζι κερδίζει τον άσο." },
        bad: { en: "Any trump beats any card of another suit.", el: "Κάθε κόζι κερδίζει κάθε χαρτί από άλλο φύλλο." },
      },
      {
        kind: "pickAll",
        ...mayPlay("2H 9H AC 7D", "KS TH", "trumps", "H"),
        text: { en: "Hearts {H} are trumps and you have no spades. What may you play?", el: "Κόζι είναι οι κούπες {H} και δεν έχεις μπαστούνι. Τι μπορείς να παίξεις;" },
        good: { en: "Right. You must play a trump, even one that can't win.", el: "Σωστά. Πρέπει να παίξεις κόζι, ακόμα κι αν δεν κερδίζει." },
        bad: { en: "Without the suit you must play a trump. It doesn't have to win.", el: "Χωρίς το φύλλο πρέπει να παίξεις κόζι. Δεν χρειάζεται να κερδίζει." },
      },
      {
        kind: "choose",
        ...amounts([0, 100, 325], HANDS.reduce((sum, kind) => sum + POINTS[kind] * { tricks: 13, hearts: 13, queens: 4, men: 8, king: 1, last: 2, trumps: 13 }[kind], 0)),
        text: { en: "The six bad hands and the four good ones balance out. What do the four final scores add up to?", el: "Οι έξι κακές παρτίδες και οι τέσσερις καλές ισορροπούν. Πόσο κάνουν μαζί τα τέσσερα τελικά σκορ;" },
        good: { en: "Yes, always 0. Anything above that is a good game!", el: "Ναι, πάντα 0. Ό,τι είναι πάνω από αυτό είναι καλό παιχνίδι!" },
        bad: { en: "1300 points are lost and 1300 are won, so it is 0.", el: "Χάνονται 1300 πόντοι και κερδίζονται 1300, άρα 0." },
      },
    ],
  },
];
