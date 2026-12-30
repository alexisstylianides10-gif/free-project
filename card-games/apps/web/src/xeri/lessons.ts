import { type Card, pointsOf, takes, worth, xeriPoints } from "@cards/xeri";
import type { Lesson as AnyLesson, Text } from "../lesson.ts";

type Lesson = AnyLesson<Card>;

const cards = (text: string) => text.split(" ") as Card[];

// The engine answers the exercises, so a lesson cannot teach a rule the game does not have.
const taking = (hand: string, pile: string) => ({
  hand: cards(hand),
  trick: cards(pile),
  right: (card: Card) => takes(card, cards(pile).at(-1)!),
});
const amounts = (values: number[], right: number) => ({
  options: values.map((n): Text => ({ en: `${n}`, el: `${n}` })),
  right: values.indexOf(right),
});
const POINTS_PILE = "KS TD 7H 2C 7S";

export const LESSONS: Lesson[] = [
  {
    id: "match",
    title: { en: "Taking the pile", el: "Πώς παίρνεις τη στοίβα" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "You get 6 cards. Four more start a pile on the table. In turn, everyone plays one card on top of it. When all hands are empty, everyone gets 6 new ones, until the pack is gone.",
          el: "Παίρνεις 6 χαρτιά. Άλλα τέσσερα ξεκινούν μια στοίβα στο τραπέζι. Με τη σειρά, ο καθένας παίζει ένα χαρτί από πάνω. Όταν αδειάσουν όλα τα χέρια, παίρνουν όλοι 6 καινούρια, μέχρι να τελειώσει η τράπουλα.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        ...taking("3S 9D KC", "4H KS 9C"),
        text: { en: "Play a card with the same rank as the top one, and the whole pile is yours. The card on the right is on top. Which card takes it?", el: "Παίξε χαρτί ίδιο με το πάνω και παίρνεις όλη τη στοίβα. Πάνω είναι το δεξί χαρτί. Ποιο χαρτί την παίρνει;" },
        good: { en: "Yes. Nine on nine. The suit doesn't matter.", el: "Ναι. Εννιά πάνω σε εννιά. Το φύλλο δεν έχει σημασία." },
        bad: { en: "Only the top card counts, and that is a 9.", el: "Μετράει μόνο το πάνω χαρτί, και αυτό είναι 9." },
      },
      {
        kind: "choose",
        cards: cards("9C 5D"),
        options: [
          { en: "It stays on top, and the next player goes", el: "Μένει από πάνω και παίζει ο επόμενος" },
          { en: "You must take it back", el: "Πρέπει να το πάρεις πίσω" },
        ],
        right: takes("5D", "9C") ? 1 : 0,
        text: { en: "A 9 is on top and you play a 5. What happens?", el: "Πάνω είναι 9 και παίζεις 5. Τι γίνεται;" },
        good: { en: "Right. You may play any card. The pile just grows.", el: "Σωστά. Μπορείς να παίξεις ό,τι θέλεις. Η στοίβα απλώς μεγαλώνει." },
        bad: { en: "No, any card may be played. This one just doesn't take anything.", el: "Όχι, επιτρέπεται κάθε χαρτί. Αυτό απλώς δεν παίρνει τίποτα." },
      },
    ],
  },
  {
    id: "jack",
    title: { en: "The jack takes everything", el: "Ο βαλές τα παίρνει όλα" },
    steps: [
      {
        kind: "pickAll",
        ...taking("JH 6S 8D QC", "TD AS 8H"),
        text: { en: "A jack takes any pile, whatever is on top. Which cards take this one?", el: "Ο βαλές παίρνει κάθε στοίβα, ό,τι κι αν είναι πάνω. Ποια χαρτιά παίρνουν αυτήν εδώ;" },
        good: { en: "Yes, the 8 and the jack.", el: "Ναι, το 8 και ο βαλές." },
        bad: { en: "Find the card that matches, and the jack.", el: "Βρες το ίδιο χαρτί και τον βαλέ." },
      },
      {
        kind: "choose",
        cards: cards("JC"),
        options: [
          { en: "It lies there and can be taken", el: "Μένει εκεί και μπορούν να τον πάρουν" },
          { en: "It takes the next card", el: "Παίρνει το επόμενο χαρτί" },
        ],
        right: takes("JC", null) ? 1 : 0,
        text: { en: "What does a jack do on an empty table?", el: "Τι κάνει ο βαλές σε άδειο τραπέζι;" },
        good: { en: "Right, so don't waste it. Keep jacks for good piles.", el: "Σωστά, άρα μην τον χαραμίζεις. Κράτα τους βαλέδες για καλές στοίβες." },
        bad: { en: "There is nothing to take, so it just lies there.", el: "Δεν έχει τι να πάρει, άρα απλώς μένει εκεί." },
      },
    ],
  },
  {
    id: "xeri",
    title: { en: "The xeri", el: "Η ξερή" },
    steps: [
      {
        kind: "tell",
        cards: cards("8S 8D"),
        text: {
          en: "When only one card lies on the table and you match it, that's a xeri: 10 points. Nothing else brings as much.",
          el: "Όταν στο τραπέζι είναι ένα μόνο χαρτί και το ταιριάξεις, κάνεις ξερή: 10 πόντοι. Τίποτα άλλο δεν δίνει τόσα.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        hand: cards("JD 8C 4S"),
        trick: cards("8H"),
        right: (card) => xeriPoints(card, ["8H"]) > 0,
        text: { en: "The 8 is alone. Which card makes a xeri?", el: "Το 8 είναι μόνο του. Ποιο χαρτί κάνει ξερή;" },
        good: { en: "Yes! 10 points.", el: "Ναι! 10 πόντοι." },
        bad: { en: "It must be the same rank. A jack takes the 8, but that is no xeri.", el: "Πρέπει να είναι ίδιο. Ο βαλές παίρνει το 8, αλλά δεν είναι ξερή." },
      },
      {
        kind: "choose",
        cards: cards("JS JD"),
        ...amounts([0, 10, 20], xeriPoints("JD", ["JS"])),
        text: { en: "A jack lies alone, and you play a jack on it. How many extra points?", el: "Ένας βαλές είναι μόνος του και παίζεις βαλέ από πάνω. Πόσοι πόντοι επιπλέον;" },
        good: { en: "Right. Jack on jack counts double.", el: "Σωστά. Βαλές πάνω σε βαλέ μετράει διπλά." },
        bad: { en: "It is a special xeri that counts double.", el: "Είναι ειδική ξερή που μετράει διπλά." },
      },
    ],
  },
  {
    id: "points",
    title: { en: "Cards that count", el: "Χαρτιά που μετράνε" },
    steps: [
      {
        kind: "pickAll",
        hand: cards("AS 9H QD 2C 5S TD"),
        right: (card) => pointsOf(card) > 0,
        text: { en: "Aces, kings, queens, jacks and 10s bring 1 point each. So does the 2 of clubs, and the 10 of diamonds brings 2. Which of these count?", el: "Άσοι, ρηγάδες, ντάμες, βαλέδες και 10άρια δίνουν από 1 πόντο. Το ίδιο και το 2 σπαθί, ενώ το 10 καρό δίνει 2. Ποια από αυτά μετράνε;" },
        good: { en: "Exactly.", el: "Ακριβώς." },
        bad: { en: "Not quite. Look for the high cards, the 10 of diamonds and the 2 of clubs.", el: "Όχι ακριβώς. Ψάξε τα ψηλά χαρτιά, το 10 καρό και το 2 σπαθί." },
      },
      {
        kind: "choose",
        cards: cards(POINTS_PILE),
        ...amounts([3, 4, 5], worth(cards(POINTS_PILE))),
        text: { en: "You take this pile. How many points are in it?", el: "Παίρνεις αυτή τη στοίβα. Πόσους πόντους έχει;" },
        good: { en: "Right: 1 for the king, 2 for the 10 of diamonds and 1 for the 2 of clubs.", el: "Σωστά: 1 για τον ρήγα, 2 για το 10 καρό και 1 για το 2 σπαθί." },
        bad: { en: "The king brings 1, the 10 of diamonds 2, the 2 of clubs 1.", el: "Ο ρήγας δίνει 1, το 10 καρό 2, το 2 σπαθί 1." },
      },
      {
        kind: "tell",
        text: {
          en: "Whoever has more than half of the cards at the end of a round gets 3 more points. Cards left on the table go to whoever took a pile last. The first to 101 points wins.",
          el: "Όποιος έχει πάνω από τα μισά χαρτιά στο τέλος του γύρου παίρνει ακόμη 3 πόντους. Ό,τι μένει στο τραπέζι πάει σε όποιον πήρε τελευταίος στοίβα. Κερδίζει όποιος φτάσει πρώτος τους 101.",
        },
      },
    ],
  },
  {
    id: "memory",
    title: { en: "Remember the cards", el: "Θυμήσου τα χαρτιά" },
    steps: [
      {
        kind: "pick",
        from: "hand",
        hand: cards("5S KD 9C"),
        right: (card) => card === "KD",
        text: { en: "The table is empty, so your card will lie alone. You have seen three kings go by, but no 5 and no 9. Which card is safest?", el: "Το τραπέζι είναι άδειο, άρα το χαρτί σου θα μείνει μόνο του. Έχεις δει να περνούν τρεις ρηγάδες, αλλά κανένα 5 ή 9. Ποιο χαρτί είναι πιο ασφαλές;" },
        good: { en: "Yes. With all four kings seen, nobody can make a xeri. That is the skill in this game.", el: "Ναι. Αφού έχεις δει και τους τέσσερις ρηγάδες, κανείς δεν κάνει ξερή. Εδώ είναι η τέχνη του παιχνιδιού." },
        bad: { en: "Someone may still hold one of those. Which rank is all gone?", el: "Κάποιος μπορεί να έχει ακόμη τέτοιο. Ποια τετράδα έχει περάσει όλη;" },
      },
      {
        kind: "tell",
        text: {
          en: "You can't look back through the pile, just like at a real table. Start by remembering jacks and the cards you hold yourself. If you are stuck, ask for a hint.",
          el: "Δεν μπορείς να ξαναδείς τη στοίβα, όπως και σε αληθινό τραπέζι. Ξεκίνα με τους βαλέδες και με όσα έχεις κι εσύ στο χέρι. Αν κολλήσεις, ζήτα βοήθεια.",
        },
      },
    ],
  },
];
