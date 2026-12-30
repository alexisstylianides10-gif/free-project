import type { GameModule } from "@cards/core";
import { biriba } from "@cards/biriba";
import { king } from "@cards/king";
import { pilotta } from "@cards/pilotta";
import { agonia } from "@cards/agonia";
import { xeri } from "@cards/xeri";

type AnyGame = GameModule<{ version: number }, unknown, unknown, unknown>;

/** Every playable game. Adding one means adding a module here. */
export const games: ReadonlyMap<string, AnyGame> = new Map([pilotta, biriba, king, xeri, agonia].map((game) => [game.id, game as unknown as AnyGame]));
