import type { GameModule } from "@cards/core";
import { pilotta } from "@cards/pilotta";

type AnyGame = GameModule<{ version: number }, unknown, unknown, unknown>;

/** Every playable game. Adding one means adding a module here. */
export const games: ReadonlyMap<string, AnyGame> = new Map([[pilotta.id, pilotta as unknown as AnyGame]]);
