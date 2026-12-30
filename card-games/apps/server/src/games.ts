import type { GameModule } from "@cards/core";
import { agonia } from "@cards/agonia";
import { biriba } from "@cards/biriba";
import { bourloto } from "@cards/bourloto";
import { diloti } from "@cards/diloti";
import { eksintaeksi } from "@cards/eksintaeksi";
import { king } from "@cards/king";
import { kontsina } from "@cards/kontsina";
import { koumkan } from "@cards/koumkan";
import { koupes } from "@cards/koupes";
import { pilotta } from "@cards/pilotta";
import { prefa } from "@cards/prefa";
import { thanasis } from "@cards/thanasis";
import { vida } from "@cards/vida";
import { xeri } from "@cards/xeri";

type AnyGame = GameModule<{ version: number }, unknown, unknown, unknown>;

/** Every playable game. Adding one means adding a module here. */
export const games: ReadonlyMap<string, AnyGame> = new Map([
  pilotta, biriba, king, xeri, agonia, diloti, kontsina, koumkan, thanasis, prefa, koupes, bourloto, vida, eksintaeksi,
].map((game) => [game.id, game as unknown as AnyGame]));
