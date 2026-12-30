import type { GameUI } from "../games.ts";
import { shelfUI } from "./shelf.tsx";
import { specs } from "./specs.ts";

export const shelf: readonly GameUI[] = specs.map(shelfUI);
