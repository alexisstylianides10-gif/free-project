import type { Look } from "./Face.tsx";
import type { Language } from "./strings.ts";

export interface Character {
  name: Record<Language, string>;
  look: Look;
}
export const who = (en: string, el: string, look: Look): Character => ({ name: { en, el }, look });

/** The bots of a quick game, by seat. In Pilotta the third one is also your partner on the journey. */
export const REGULARS: Character[] = [
  who("Despina", "Δέσποινα", { hair: "#5b3a24", style: "bun", colour: "#c8202f" }),
  who("Kyriakos", "Κυριάκος", { hair: "#2b2320", style: "short", colour: "#3f9b57", moustache: true }),
  who("Eleni", "Ελένη", { hair: "#6b3f22", style: "long", colour: "#ffd23f" }),
  who("Andreas", "Ανδρέας", { hair: "#3a2a20", style: "cap", colour: "#c8202f" }),
];
