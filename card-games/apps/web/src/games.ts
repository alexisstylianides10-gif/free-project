import type { ComponentType } from "preact";
import { agoniaUI } from "./agonia/index.tsx";
import { biribaUI } from "./biriba/index.tsx";
import { kingUI } from "./king/index.tsx";
import { pilottaUI } from "./pilotta/index.tsx";
import { shelf } from "./shelf/index.ts";
import { xeriUI } from "./xeri/index.tsx";
import type { Said } from "./Reactions.tsx";
import type { Language, Strings } from "./strings.ts";
import type { AnySeat, NewTable, Screen } from "./table.ts";

/** What the app gives a game's start page. */
export interface StartProps {
  t: Strings;
  language: Language;
  languageButton: preact.ComponentChildren;
  /** Changes to another game. */
  gamePicker: preact.ComponentChildren;
  busy: boolean;
  /** Why the last try to open a table failed. */
  problem: string | null;
  onCalm: () => void;
  /** Opens a table against bots. `before` hears its id before the table is shown. */
  onPlay: (table: NewTable, before?: (id: string) => void) => void;
  /** Goes on to choose a name and open a table for friends. */
  onFriends: (table: NewTable) => void;
  /** Set when this device still has a seat somewhere. */
  onResume: (() => void) | null;
  /** Set when there are finished games to look at. */
  onHistory: (() => void) | null;
  /** The table that was just left, if any. */
  left: string | null;
}

/** What the app gives a game's table. */
export interface BoardProps {
  screen: Screen<unknown> & { view: {} };
  seat: AnySeat;
  t: Strings;
  language: Language;
  said: Said;
  onLeave: () => void;
}

/** A game's half of the web app. Lobbies, links, names, clocks and history are shared by all games. */
export interface GameUI {
  id: string;
  words(t: Strings, language: Language): { title: string; share: string; invitedBy: (names: string) => string };
  Start: ComponentType<StartProps>;
  Board: ComponentType<BoardProps>;
}

/** Every game with screens. Adding one means adding it here and in the server's games.ts. */
export const gameUIs: readonly GameUI[] = [pilottaUI, biribaUI, kingUI, xeriUI, agoniaUI, ...shelf];
export const uiOf = (id: string) => gameUIs.find((g) => g.id === id) ?? gameUIs[0]!;
