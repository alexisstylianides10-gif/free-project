import { expect, it } from "vitest";
import { fromServer, summarise } from "../src/history.ts";
import type { Player, Screen } from "../src/table.ts";

const person = (name: string): Player => ({ kind: "person", name, host: false, here: true, asleep: false });
const screen = (extra: Partial<Screen<unknown>>): Screen<unknown> => ({
  game: "pilotta", seat: 0, revision: 1, friends: true, round: 2, level: "easy", options: {}, moveClock: 0, clock: null, wins: null, view: {},
  players: [person("Me"), person("Maria"), { kind: "bot" }, person("Anna")], teams: [0, 1, 0, 1], outcome: null, ...extra,
});

it("remembers nothing until the game is over", () => expect(summarise("T", screen({}), 5)).toBeNull());

it("tells partners from opponents, whatever seat you have", () => {
  const outcome = { places: [2, 1, 2, 1], scores: [120, 155, 120, 155] };
  expect(summarise("T", screen({ outcome }), 5)).toEqual({
    id: "T.2", game: "pilotta", at: 5, place: 2, scores: [120, 155], partners: [], rivals: ["Maria", "Anna"], bots: 1, level: "easy",
  });
  expect(summarise("T", screen({ outcome, seat: 1 }), 5)).toMatchObject({ place: 1, scores: [155, 120], partners: ["Anna"], rivals: ["Me"] });
});

it("lists every score in a game without partners", () => {
  const outcome = { places: [2, 3, 1, 4], scores: [30, 20, 40, 10] };
  expect(summarise("T", screen({ outcome, teams: [0, 1, 2, 3] }), 5)).toMatchObject({ place: 2, scores: [30, 40, 20, 10], partners: [] });
});

it("shows a game from the server like one from this device", () => {
  const past = {
    id: "T.2", game: "pilotta", at: 5, level: "easy" as const, seat: 0, teams: [0, 1, 0, 1], places: [2, 1, 2, 1], scores: [120, 155, 120, 155],
    players: [{ kind: "account" as const, username: "me", name: "Me" }, { kind: "guest" as const }, { kind: "bot" as const }, { kind: "deleted" as const }],
  };
  expect(fromServer(past, { guest: "Guest", deleted: "Gone" })).toEqual({ id: "T.2", game: "pilotta", at: 5, place: 2, scores: [120, 155], partners: [], rivals: ["Guest", "Gone"], bots: 1, level: "easy" });
});
