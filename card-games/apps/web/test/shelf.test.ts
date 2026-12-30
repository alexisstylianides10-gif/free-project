import type { BotLevel } from "@cards/core";
import { seededRandom } from "@cards/core";
import type { Hint } from "@cards/kit";
import { describe, expect, it } from "vitest";
import { bourloto } from "@cards/bourloto";
import { diloti } from "@cards/diloti";
import { eksintaeksi } from "@cards/eksintaeksi";
import { kontsina } from "@cards/kontsina";
import { koumkan } from "@cards/koumkan";
import { koupes } from "@cards/koupes";
import { prefa } from "@cards/prefa";
import { thanasis } from "@cards/thanasis";
import { vida } from "@cards/vida";
import { specs } from "../src/shelf/specs.ts";
import { type AnyAction, type Pair, type View, fill, sideOfSeat } from "../src/shelf/spec.ts";

const LANGUAGES = ["en", "el"] as const;
interface AnyGame {
  id: string;
  rules: { options: Record<string, readonly number[]>; seats: readonly number[]; lowWins?: boolean; teamOf(seat: number, seats: number): number };
  create(options: unknown, random: (n: number) => number, seats: number): { turn: number; phase: string };
  toAct(state: unknown): number | null;
  viewFor(state: unknown, seat: number): View;
  hint(state: unknown, seat: number, random: unknown): Hint<AnyAction> | null;
  bot(input: unknown, level: BotLevel, random: unknown): unknown;
  apply(state: unknown, seat: number, action: unknown, random: unknown): { ok: true; value: never } | { ok: false; code: string };
}
const games = new Map(([diloti, kontsina, koumkan, thanasis, prefa, koupes, bourloto, vida, eksintaeksi] as unknown as AnyGame[]).map((g) => [g.id, g]));

/** Texts have both languages, and only marks that Rich and fill know. */
const check = (pair: Pair | null | undefined, why: Record<string, unknown> = {}) => {
  if (!pair) return;
  LANGUAGES.forEach((language, i) => {
    const text = fill(pair[i]!, { n: 2, card: "7S", suit: "H", who: "Ana", ...why }, language);
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/undefined|null|NaN|=>|\{(?![SHDC]\})/);
    for (const [, list] of text.matchAll(/\[(.*?)\]/g)) for (const card of list!.split(" ")) expect(card, text).toMatch(/^([2-9TJQKA][SHDC]|XX)$/);
  });
};

describe.each(specs.map((s) => [s.id, s] as const))("%s", (id, spec) => {
  const game = games.get(id)!;

  it("offers what the game allows", () => {
    expect([...spec.seats]).toEqual([...game.rules.seats]);
    expect(Object.keys(game.rules.options)).toEqual([spec.option.key]);
    expect(spec.option.values.map(([v]) => v)).toEqual([...game.rules.options[spec.option.key]!]);
    expect(spec.lowWins ?? false).toBe(game.rules.lowWins ?? false);
    for (const seats of spec.seats) for (let s = 0; s < seats; s++) expect(sideOfSeat(spec, s, seats)).toBe(game.rules.teamOf(s, seats));
    for (const pair of [spec.title, spec.tagline, spec.option.label, ...spec.counts.flat(), ...Object.values(spec.why), ...Object.values(spec.rows), ...Object.values(spec.notes)]) check(pair);
    expect(spec.hero).toHaveLength(4);
  });

  it("has words for everything that happens in real games", () => {
    for (const seats of spec.seats) {
      const random = seededRandom(seats);
      let state = game.create({ [spec.option.key]: spec.option.values[0]![0] }, random, seats);
      for (let step = 0; step < 420 && state.phase !== "gameOver"; step++) {
        const seat = game.toAct(state);
        for (let s = 0; s < seats; s++) {
          const view = game.viewFor(state, s);
          check(spec.about(view));
          for (const side of new Set(Array.from({ length: seats }, (_, i) => sideOfSeat(spec, i, seats)))) check(spec.note(view, side));
          for (let other = 0; other < seats; other++) {
            check(spec.says?.(view, other));
            check(spec.rummy?.deed(view, other));
          }
          const news = spec.news?.(view);
          if (news) {
            check(news.title);
            check(news.note);
          }
          expect(spec.sort(view.hand, view).toSorted()).toEqual([...view.hand].sort());
          if (view.moves.length > 0) check(spec.ask?.(view));
          for (const move of view.moves.slice(0, 40)) check(spec.move(move, view));
          const resting = spec.tricks?.of(view).lastTrick;
          if (resting) expect(spec.tricks!.winner(resting, view)).toBeLessThan(seats);
          if (view.result) {
            for (const row of view.result.rows) expect(spec.rows[row.key], row.key).toBeDefined();
            const { note } = view.result;
            if (note) check(spec.noteText?.(note, view) ?? spec.notes[note.key] ?? expect.fail(note.key));
          }
          if (spec.rummy) {
            const own = spec.rummy.own(view).flat();
            const hand = [...view.hand];
            for (const card of own) hand.splice(hand.indexOf(card), 1);
            expect(hand.length).toBe(view.hand.length - own.length);
            spec.rummy.beside(view);
            spec.rummy.groups(view);
          }
        }
        if (seat === null || state.phase === "handOver") {
          const next = game.apply(state, 0, { type: "nextHand" }, random);
          if (!next.ok) throw new Error(next.code);
          state = next.value;
          continue;
        }
        if (step % 9 === 0) {
          const hint = game.hint(state, seat, random)!;
          expect(spec.why[hint.why.key], hint.why.key).toBeDefined();
          check(spec.why[hint.why.key], hint.why as never);
        }
        const { moves } = game.viewFor(state, seat);
        // Mostly real moves of every kind, not only good ones.
        const next = game.apply(state, seat, moves[random(moves.length)], random);
        if (!next.ok) throw new Error(next.code);
        state = next.value;
      }
    }
  }, 60_000);

  it.each(spec.lessons.flatMap((l) => l.steps.map((step, i) => ({ name: `${l.id} ${i + 1}`, step }))))("lesson $name can be solved and can be got wrong", ({ step }) => {
    if (step.kind === "pick" || step.kind === "pickAll") {
      const right = step.hand!.filter(step.right);
      expect(right.length).toBeGreaterThan(0);
      expect(right.length).toBeLessThan(step.hand!.length);
      if (step.kind === "pick") expect(right).toHaveLength(1);
    }
    if (step.kind === "choose") expect(step.options[step.right]).toBeDefined();
    for (const { en, el } of [step.text, ...("good" in step ? [step.good, step.bad] : []), ...(step.kind === "choose" ? step.options : [])]) check([en, el]);
  });
});

// The words name particular answers. These are the engines'.
it("lessons explain the answers the engines give", () => {
  const right = specs.map((spec) => [spec.id, spec.lessons.flatMap((l) => l.steps).flatMap((step) => (step.kind === "tell" ? [] : step.kind === "choose" ? [step.options[step.right]!.en] : [step.hand!.filter(step.right).join(" ")]))]);
  expect(Object.fromEntries(right)).toMatchSnapshot();
});
