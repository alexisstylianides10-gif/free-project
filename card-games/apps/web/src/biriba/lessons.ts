import { type Card, type Suit, arrange, bonusOf, pointsIn } from "@cards/biriba";
import type { Lesson as AnyLesson, Text } from "../lesson.ts";

type Lesson = AnyLesson<Card>;

const cards = (text: string) => text.split(" ") as Card[];
const yesNo: Text[] = [{ en: "Yes", el: "Ναι" }, { en: "No", el: "Όχι" }];

// The engine answers the exercises, so a lesson cannot teach a rule the game does not have.
const isGroup = (text: string) => ({ options: yesNo, right: arrange(cards(text), true).length > 0 ? 0 : 1 });
/** The only way to put down as many cards as possible from this hand. */
const longest = (hand: Card[]) => {
  let best: Card[] = [];
  for (let picks = 0; picks < 2 ** hand.length; picks++) {
    const some = hand.filter((_, i) => picks & (1 << i));
    if (some.length > best.length && arrange(some, true).length > 0) best = some;
  }
  return (card: Card) => best.includes(card);
};
const bonus = (text: string, kozi: Suit | null) => bonusOf(arrange(cards(text), true)[0]!, kozi);
const amounts = (values: number[], right: number) => ({ options: values.map((n): Text => ({ en: `${n}`, el: `${n}` })), right: values.indexOf(right) });

const CLEAN = "5S 6S 7S 8S 9S TS JS";
const DIRTY = "5S 6S 7S XX 9S TS JS";
const KOZI = "4H 5H 6H 7H 8H 9H TH";
const LEFT = "XX AS KD 4C";

export const LESSONS: Lesson[] = [
  {
    id: "groups",
    title: { en: "What goes together", el: "Τι ταιριάζει με τι" },
    steps: [
      {
        kind: "tell",
        cards: cards("6H 7H 8H"),
        text: {
          en: "Biriba is about putting cards on the table in groups. A run is 3 or more in a row in the same suit. An ace can go below the 2 or above the king.",
          el: "Στην μπιρίμπα κατεβάζεις χαρτιά σε ομάδες. Σειρά είναι 3 ή περισσότερα στη σειρά στην ίδια φυλή. Ο άσος μπαίνει κάτω από το 2 ή πάνω από τον ρήγα.",
        },
      },
      {
        kind: "pickAll",
        hand: cards("9S TS JS QS JH 4C KD"),
        right: longest(cards("9S TS JS QS JH 4C KD")),
        text: { en: "Tap all the cards that make one long run.", el: "Πάτα όλα τα χαρτιά που κάνουν μία μεγάλη σειρά." },
        good: { en: "Right! 9, 10, jack and queen of spades.", el: "Σωστά! 9, 10, βαλές και ντάμα μπαστούνι." },
        bad: { en: "Not quite. They must follow each other, all in the same suit.", el: "Όχι ακριβώς. Πρέπει να είναι συνεχόμενα και στην ίδια φυλή." },
      },
      {
        kind: "tell",
        cards: cards("9S 9H 9C"),
        text: {
          en: "A set is 3 or more cards of the same rank. Two packs are in play, so the same card can even be there twice.",
          el: "Όμοια είναι 3 ή περισσότερα χαρτιά με την ίδια αξία. Παίζουμε με δύο τράπουλες, άρα το ίδιο χαρτί μπορεί να υπάρχει και δύο φορές.",
        },
      },
      {
        kind: "choose",
        cards: cards("JD QD KS"),
        ...isGroup("JD QD KS"),
        text: { en: "Can you put these three down?", el: "Κατεβαίνουν αυτά τα τρία;" },
        good: { en: "Right. The king is in another suit.", el: "Σωστά. Ο ρήγας είναι από άλλη φυλή." },
        bad: { en: "Look at the suits: the king is a spade.", el: "Κοίτα τις φυλές: ο ρήγας είναι μπαστούνι." },
      },
    ],
  },
  {
    id: "wild",
    title: { en: "Wild cards", el: "Μπαλαντέρ" },
    steps: [
      {
        kind: "tell",
        cards: cards("XX 2C"),
        text: {
          en: "Jokers and 2s are wild: they can stand for a card you don't have. Only one wild card may go in a group.",
          el: "Τα τζόκερ και τα 2 είναι μπαλαντέρ: παίρνουν τη θέση ενός χαρτιού που δεν έχεις. Κάθε ομάδα μπορεί να έχει μόνο έναν μπαλαντέρ.",
        },
      },
      {
        kind: "choose",
        cards: cards("5H XX 7H"),
        ...isGroup("5H XX 7H"),
        text: { en: "The joker stands for the 6. Is this a run?", el: "Το τζόκερ παίζει ως 6. Είναι σειρά;" },
        good: { en: "Yes! If the real 6 comes later, the joker moves to an end of the run.", el: "Ναι! Αν έρθει αργότερα το κανονικό 6, το τζόκερ πάει στην άκρη της σειράς." },
        bad: { en: "It is: 5, joker as the 6, and 7.", el: "Κι όμως είναι: 5, τζόκερ στη θέση του 6, και 7." },
      },
      {
        kind: "choose",
        cards: cards("5H XX 7H 2S 9H"),
        ...isGroup("5H XX 7H 2S 9H"),
        text: { en: "And this one, with a joker and a 2?", el: "Κι αυτή, με ένα τζόκερ και ένα 2;" },
        good: { en: "Right, it isn't. That would be two wild cards.", el: "Σωστά, δεν γίνεται. Θα είχε δύο μπαλαντέρ." },
        bad: { en: "No: only one wild card in a group.", el: "Όχι: μόνο ένας μπαλαντέρ σε κάθε ομάδα." },
      },
      {
        kind: "choose",
        cards: cards("AS 2S 3S XX 5S"),
        ...isGroup("AS 2S 3S XX 5S"),
        text: { en: "Look closely at the 2. Can you put this down?", el: "Πρόσεξε το 2. Κατεβαίνει αυτό;" },
        good: { en: "Yes! The 2 of spades is in its own place, so it isn't wild. Only the joker is.", el: "Ναι! Το 2 μπαστούνι είναι στη δική του θέση, άρα δεν είναι μπαλαντέρ. Μόνο το τζόκερ είναι." },
        bad: { en: "It works: the 2 of spades is just a 2 here, so there is only one wild card.", el: "Κι όμως: το 2 μπαστούνι παίζει εδώ σαν κανονικό 2, άρα υπάρχει μόνο ένας μπαλαντέρ." },
      },
    ],
  },
  {
    id: "turn",
    title: { en: "Your turn", el: "Η σειρά σου" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "First you draw one card, or take the whole pile of thrown cards. Then you put down as many groups as you like, and add cards to your team's groups. Last, you throw one card away.",
          el: "Πρώτα τραβάς ένα χαρτί ή παίρνεις όλα τα πεταμένα. Μετά κατεβάζεις όσες ομάδες θέλεις και προσθέτεις χαρτιά στις ομάδες της ομάδας σου. Στο τέλος πετάς ένα χαρτί.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        hand: cards("TD 5D 9S KC"),
        right: (card) => arrange([...cards("6D 7D 8D 9D"), card], true).length > 0 && !arrange([...cards("6D 7D 8D 9D"), card], true)[0]!.cards.includes("5D"),
        text: { en: "Your team has [6D 7D 8D 9D] on the table. Which card can go on its right end?", el: "Η ομάδα σου έχει κάτω [6D 7D 8D 9D]. Ποιο χαρτί μπαίνει στο δεξί άκρο;" },
        good: { en: "Right, the 10 of diamonds. The 5 would fit too, at the other end.", el: "Σωστά, το 10 καρό. Και το 5 ταιριάζει, στην άλλη άκρη." },
        bad: { en: "It must be a diamond, and come right after the 9.", el: "Πρέπει να είναι καρό και να έρχεται αμέσως μετά το 9." },
      },
      {
        kind: "tell",
        text: {
          en: "Careful with the pile. If only one card lies there and you take it, you can't throw it straight back. And when only 2 people play, you must put down at least one of the cards you took.",
          el: "Πρόσεχε με τα πεταμένα. Αν είναι μόνο ένα χαρτί και το πάρεις, δεν μπορείς να το πετάξεις πίσω αμέσως. Κι όταν παίζουν μόνο 2, πρέπει να κατεβάσεις τουλάχιστον ένα από αυτά που πήρες.",
        },
      },
      {
        kind: "pick",
        from: "hand",
        hand: cards("8H 4C QD"),
        right: (card) => arrange([...cards("5H 6H 7H"), card], true).length > 0,
        text: { en: "The other team has [5H 6H 7H]. Which card should you NOT throw?", el: "Οι άλλοι έχουν κάτω [5H 6H 7H]. Ποιο χαρτί ΔΕΝ πρέπει να πετάξεις;" },
        good: { en: "Right. They would take the 8, and the whole pile with it.", el: "Σωστά. Θα έπαιρναν το 8, και μαζί όλα τα πεταμένα." },
        bad: { en: "Which one can they add to their run?", el: "Ποιο μπορούν να βάλουν στη σειρά τους;" },
      },
    ],
  },
  {
    id: "biriba",
    title: { en: "Making a biriba", el: "Κάνε μπιρίμπα" },
    steps: [
      {
        kind: "tell",
        cards: cards(CLEAN),
        text: {
          en: `A group of 7 or more cards is a biriba. This is where the points are: a run without a wild card brings ${bonus(CLEAN, null)}.`,
          el: `Μια ομάδα με 7 ή περισσότερα χαρτιά είναι μπιρίμπα. Από εδώ βγαίνουν οι πόντοι: μια σειρά χωρίς μπαλαντέρ δίνει ${bonus(CLEAN, null)}.`,
        },
      },
      {
        kind: "choose",
        cards: cards(DIRTY),
        ...amounts([0, 100, 200], bonus(DIRTY, null)),
        text: { en: "With a wild card in it, a biriba is dirty and brings half. How much is this one?", el: "Με μπαλαντέρ μέσα, η μπιρίμπα είναι λερωμένη και δίνει τα μισά. Πόσο κάνει αυτή;" },
        good: { en: "Right, 100. Clean ones are worth waiting for.", el: "Σωστά, 100. Οι καθαρές αξίζουν την υπομονή." },
        bad: { en: "Half of 200.", el: "Τα μισά του 200." },
      },
      {
        kind: "choose",
        cards: cards(KOZI),
        ...amounts([200, 300, 400], bonus(KOZI, "H")),
        text: { en: "The first card turned over names the kozi, a suit that counts double in runs. The kozi is {H}. How much is this biriba?", el: "Το πρώτο χαρτί που ανοίγει δείχνει το κόζι, τη φυλή που μετράει διπλά στις σειρές. Κόζι είναι {H}. Πόσο κάνει αυτή η μπιρίμπα;" },
        good: { en: "Right: 200, doubled.", el: "Σωστά: 200 επί δύο." },
        bad: { en: "A clean run is 200, and kozi doubles it.", el: "Η καθαρή σειρά κάνει 200, και το κόζι τη διπλασιάζει." },
      },
      {
        kind: "tell",
        text: {
          en: "7 or more of the same rank bring 300, or 150 with a wild card. A full run of all 13 cards brings 1000, or 2000 in the kozi!",
          el: "7 ή περισσότερα όμοια δίνουν 300, ή 150 με μπαλαντέρ. Μια σειρά και με τα 13 χαρτιά δίνει 1000, ή 2000 στο κόζι!",
        },
      },
    ],
  },
  {
    id: "biribaki",
    title: { en: "The biribaki", el: "Το μπιριμπάκι" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Two packets of 11 cards wait at the side: the biribakia. When your team has a biriba and you run out of cards, you pick one up and play on with it. Each team can take one.",
          el: "Στην άκρη περιμένουν δύο πακέτα με 11 χαρτιά: τα μπιριμπάκια. Όταν η ομάδα σου έχει μπιρίμπα και μείνεις χωρίς χαρτιά, παίρνεις ένα και συνεχίζεις. Κάθε ομάδα παίρνει ένα.",
        },
      },
      {
        kind: "choose",
        options: [{ en: "By putting it down", el: "Να το κατεβάσω" }, { en: "By throwing it", el: "Να το πετάξω" }],
        right: 0,
        text: { en: "You have one card left, and it fits one of your groups. What is the better way to take the biribaki?", el: "Σου έμεινε ένα χαρτί που ταιριάζει σε ομάδα σου. Πώς είναι καλύτερα να πάρεις το μπιριμπάκι;" },
        good: { en: "Yes! Then you pick up the 11 cards at once and go on with the same turn. If you throw it, you wait for your next turn.", el: "Ναι! Έτσι παίρνεις τα 11 χαρτιά αμέσως και συνεχίζεις την ίδια σειρά. Αν το πετάξεις, περιμένεις την επόμενη." },
        bad: { en: "That works, but then your turn ends and you must wait to use the new cards.", el: "Γίνεται, αλλά τότε τελειώνει η σειρά σου και περιμένεις για να παίξεις τα νέα χαρτιά." },
      },
      {
        kind: "choose",
        options: yesNo,
        right: 1,
        text: { en: "Your team has no biriba yet. May you put down all your cards?", el: "Η ομάδα σου δεν έχει ακόμα μπιρίμπα. Μπορείς να κατεβάσεις όλα τα χαρτιά σου;" },
        good: { en: "Right. Until then you keep at least one card after you throw.", el: "Σωστά. Μέχρι τότε κρατάς τουλάχιστον ένα χαρτί αφού πετάξεις." },
        bad: { en: "No. First your team needs a biriba.", el: "Όχι. Πρώτα η ομάδα σου χρειάζεται μπιρίμπα." },
      },
    ],
  },
  {
    id: "closing",
    title: { en: "Closing and the score", el: "Κλείσιμο και σκορ" },
    steps: [
      {
        kind: "tell",
        text: {
          en: "Once your team has taken its biribaki, you can close: throw your very last card. The hand ends and your team gets 100 points. A team without a biribaki loses 100.",
          el: "Αφού η ομάδα σου πάρει το μπιριμπάκι, μπορείς να κλείσεις: πετάς το τελευταίο σου χαρτί. Η παρτίδα τελειώνει και η ομάδα σου παίρνει 100 πόντους. Όποια ομάδα δεν πήρε μπιριμπάκι χάνει 100.",
        },
      },
      {
        kind: "tell",
        cards: cards("XX AS KD 2C 4H"),
        text: {
          en: "Every card counts: joker 20, ace 15, king down to 8 and the 2s 10, and 7 down to 3 only 5. On the table they count for you. In your hand they count against you!",
          el: "Κάθε χαρτί μετράει: τζόκερ 20, άσος 15, από ρήγα ως 8 και τα 2 από 10, και από 7 ως 3 μόνο 5. Κάτω μετράνε υπέρ σου. Στο χέρι μετράνε εναντίον σου!",
        },
      },
      {
        kind: "choose",
        cards: cards(LEFT),
        ...amounts([-4, -50, -100], -pointsIn(cards(LEFT))),
        text: { en: "Someone closed, and you still hold these. What do they cost you?", el: "Κάποιος έκλεισε κι εσύ κρατάς ακόμα αυτά. Πόσο σου κοστίζουν;" },
        good: { en: "Right: 20 + 15 + 10 + 5.", el: "Σωστά: 20 + 15 + 10 + 5." },
        bad: { en: "Add them up: 20 + 15 + 10 + 5.", el: "Πρόσθεσέ τα: 20 + 15 + 10 + 5." },
      },
      {
        kind: "tell",
        text: {
          en: "You play hand after hand until a team has more than 3000 points. You're ready. Good luck!",
          el: "Παίζετε παρτίδες μέχρι μια ομάδα να περάσει τους 3000 πόντους. Αυτό ήταν. Καλή τύχη!",
        },
      },
    ],
  },
];
