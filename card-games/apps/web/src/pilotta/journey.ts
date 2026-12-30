import type { BotLevel } from "@cards/core";
import type { Look } from "../Face.tsx";
import type { Language } from "../strings.ts";

type Text = Record<Language, string>;
export interface Character {
  name: Text;
  look: Look;
}
export interface Stop {
  id: string;
  place: Text;
  /** Where it is, in degrees. */
  at: [east: number, north: number];
  level: BotLevel;
  target: number;
  /** Who sits on your right and on your left. */
  rivals: [Character, Character];
  greeting: Text;
}

const who = (en: string, el: string, look: Look): Character => ({ name: { en, el }, look });

/** The bots of a quick game, by seat. The third one is also your partner on the journey. */
export const REGULARS: Character[] = [
  who("Despina", "Δέσποινα", { hair: "#5b3a24", style: "bun", colour: "#c8202f" }),
  who("Kyriakos", "Κυριάκος", { hair: "#2b2320", style: "short", colour: "#3f9b57", moustache: true }),
  who("Eleni", "Ελένη", { hair: "#6b3f22", style: "long", colour: "#ffd23f" }),
  who("Andreas", "Ανδρέας", { hair: "#3a2a20", style: "cap", colour: "#c8202f" }),
];
export const PARTNER = REGULARS[2]!;

export const STOPS: Stop[] = [
  {
    id: "polis", place: { en: "Polis", el: "Πόλις" }, at: [32.43, 35.03], level: "easy", target: 151,
    rivals: [
      who("Loizos", "Λοΐζος", { skin: "#d9a679", hair: "#e9e9e6", style: "cap", colour: "#1b5e9b", moustache: true }),
      who("Maroulla", "Μαρούλλα", { hair: "#8a8580", style: "scarf", colour: "#c8202f" }),
    ],
    greeting: { en: "Sit, sit! We only play for fun here.", el: "Κάτσε, κάτσε! Εδώ παίζουμε για πλάκα." },
  },
  {
    id: "paphos", place: { en: "Paphos", el: "Πάφος" }, at: [32.41, 34.77], level: "easy", target: 151,
    rivals: [
      who("Neophytos", "Νεόφυτος", { hair: "#b8b4ae", style: "bald", colour: "#3f9b57", glasses: "clear" }),
      who("Androulla", "Ανδρούλλα", { skin: "#e5b48b", hair: "#7a2f1c", style: "curly", colour: "#7b4aa0" }),
    ],
    greeting: { en: "You beat Loizos? Everyone beats Loizos.", el: "Κέρδισες τον Λοΐζο; Όλοι τον κερδίζουν." },
  },
  {
    id: "omodos", place: { en: "Omodos", el: "Όμοδος" }, at: [32.81, 34.86], level: "medium", target: 151,
    rivals: [
      who("Savvas", "Σάββας", { skin: "#d9a679", hair: "#1f1a18", style: "bald", colour: "#7a1f3d", moustache: true }),
      who("Chrystalla", "Χρυστάλλα", { hair: "#a9a39c", style: "bun", colour: "#1b5e9b", glasses: "clear" }),
    ],
    greeting: { en: "Up here we count the points. All of them.", el: "Εδώ πάνω μετράμε τους πόντους. Όλους." },
  },
  {
    id: "limassol", place: { en: "Limassol", el: "Λεμεσός" }, at: [33.05, 34.69], level: "medium", target: 151,
    rivals: [
      who("Stelios", "Στέλιος", { hair: "#2b2320", style: "short", colour: "#ef7d32", glasses: "dark" }),
      who("Ioanna", "Ιωάννα", { skin: "#e5b48b", hair: "#1f1a18", style: "long", colour: "#c8202f" }),
    ],
    greeting: { en: "Quick game? We have somewhere better to be.", el: "Ένα γρήγορο; Έχουμε και δουλειές." },
  },
  {
    id: "lefkara", place: { en: "Lefkara", el: "Λεύκαρα" }, at: [33.31, 34.88], level: "medium", target: 151,
    rivals: [
      who("Theodora", "Θεοδώρα", { hair: "#d8d4ce", style: "scarf", colour: "#4c6376", glasses: "clear" }),
      who("Panagis", "Παναής", { skin: "#d9a679", hair: "#8a8580", style: "short", colour: "#3f9b57", beard: true }),
    ],
    greeting: { en: "I make lace. I am very, very patient.", el: "Κεντώ λευκαρίτικα. Έχω πολλή, πολλή υπομονή." },
  },
  {
    id: "larnaca", place: { en: "Larnaca", el: "Λάρνακα" }, at: [33.63, 34.92], level: "hard", target: 151,
    rivals: [
      who("Kostis", "Κωστής", { skin: "#c98f63", hair: "#2b2320", style: "cap", colour: "#0f3d69", beard: true }),
      who("Rita", "Ρίτα", { hair: "#c98a2b", style: "curly", colour: "#1b8a8a", glasses: "dark" }),
    ],
    greeting: { en: "We remember every card. Do you?", el: "Θυμόμαστε κάθε χαρτί. Εσύ;" },
  },
  {
    id: "nicosia", place: { en: "Nicosia", el: "Λευκωσία" }, at: [33.36, 35.16], level: "hard", target: 301,
    rivals: [
      who("Evagoras", "Ευαγόρας", { hair: "#e9e9e6", style: "short", colour: "#14222e", beard: true, glasses: "clear" }),
      who("Loukia", "Λουκία", { skin: "#e5b48b", hair: "#1f1a18", style: "bun", colour: "#7a1f3d" }),
    ],
    greeting: { en: "So you are the one they all talk about.", el: "Ώστε εσύ είσαι που λένε όλοι." },
  },
];
export const ALL_STARS = STOPS.length * 3;

/** One star for a win, and more for winning by a lot. */
export const SECOND_STAR = 40;
export const THIRD_STAR = 80;
export const starsFor = (ours: number, theirs: number, won: boolean) => (!won ? 0 : ours - theirs >= THIRD_STAR ? 3 : ours - theirs >= SECOND_STAR ? 2 : 1);

export type Stars = Record<string, number>;
/** The first stop is open. Winning at a stop opens the one after it. */
export const isOpen = (stars: Stars, index: number) => index === 0 || (stars[STOPS[index - 1]!.id] ?? 0) > 0;
export const countStars = (stars: Stars) => STOPS.reduce((sum, { id }) => sum + (stars[id] ?? 0), 0);

const SAVED = "cards.journey";
interface Progress {
  stars: Stars;
  /** The latest journey game, so that a refresh comes back to the right opponents. */
  game: { table: string; stop: string } | null;
}

/** Reads what the device kept, dropping anything that makes no sense. */
export function parseProgress(text: string | null): Progress {
  try {
    const { stars, game } = JSON.parse(text ?? "{}");
    const clean = STOPS.map(({ id }) => [id, stars?.[id]] as const).filter(([, n]) => n === 1 || n === 2 || n === 3);
    return { stars: Object.fromEntries(clean), game: typeof game?.table === "string" && typeof game.stop === "string" ? game : null };
  } catch {
    return { stars: {}, game: null };
  }
}

// Kept in memory too, for browsers with storage switched off.
let progress: Progress | null = null;
const read = (): Progress => {
  if (!progress) {
    let text: string | null = null;
    try {
      text = localStorage.getItem(SAVED);
    } catch {}
    progress = parseProgress(text);
  }
  return progress;
};
const write = (next: Progress) => {
  progress = next;
  try {
    localStorage.setItem(SAVED, JSON.stringify(next));
  } catch {}
};

export const savedStars = () => read().stars;
/** Keeps the best result at each stop. */
export function earn(stop: string, stars: number) {
  const now = read();
  if (stars > (now.stars[stop] ?? 0)) write({ ...now, stars: { ...now.stars, [stop]: stars } });
}
export const setOut = (table: string, stop: string) => write({ ...read(), game: { table, stop } });
export const stopOf = (table: string) => {
  const { game } = read();
  return game?.table === table ? STOPS.find((s) => s.id === game.stop) : undefined;
};
