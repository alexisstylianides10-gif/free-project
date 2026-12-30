import { useState } from "preact/hooks";
import { Face } from "../Face.tsx";
import { ALL_STARS, PARTNER, SECOND_STAR, STOPS, type Stop, THIRD_STAR, countStars, isOpen, savedStars } from "./journey.ts";
import type { Language, Strings } from "../strings.ts";

// The coast, in degrees east and north, clockwise from the north-west. Simplified.
const COAST = [
  [32.28, 35.1], [32.43, 35.045], [32.55, 35.17], [32.65, 35.19], [32.83, 35.15], [32.93, 35.21], [32.92, 35.4], [33.1, 35.36], [33.32, 35.345], [33.65, 35.36],
  [33.95, 35.43], [34.2, 35.54], [34.59, 35.7], [34.47, 35.58], [34.22, 35.44], [33.97, 35.32], [33.9, 35.22], [33.96, 35.11], [34.08, 34.97], [33.95, 34.975],
  [33.72, 34.98], [33.64, 34.92], [33.61, 34.82], [33.34, 34.735], [33.1, 34.7], [33.03, 34.66], [33.02, 34.57], [32.93, 34.58], [32.92, 34.65], [32.78, 34.665],
  [32.62, 34.66], [32.44, 34.73], [32.39, 34.77], [32.32, 34.87], [32.31, 34.98],
] as const;
const x = (east: number) => (east - 32.16) * 118;
const y = (north: number) => (35.78 - north) * 144;
const WIDTH = 300;
const HEIGHT = 184;

export function StarRow({ count, label }: { count: number; label: string }) {
  return (
    <span class="stars" role="img" aria-label={label}>
      {[1, 2, 3].map((n) => (
        <svg key={n} class={n <= count ? "on" : ""} style={{ "--i": n }} viewBox="0 0 24 24"><path d="M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.2L12 17.9l-6.4 3.6L7 14.3l-5.3-5 7.2-.9z" /></svg>
      ))}
    </span>
  );
}

interface Props {
  t: Strings;
  language: Language;
  busy: boolean;
  problem: string | null;
  onPlay: (stop: Stop) => void;
  onBack: () => void;
}

export function Journey({ t, language, busy, problem, onPlay, onBack }: Props) {
  const stars = savedStars();
  const open = STOPS.filter((_, i) => isOpen(stars, i));
  const [chosen, setChosen] = useState(open.find((s) => !stars[s.id]) ?? STOPS[0]!);
  const index = STOPS.indexOf(chosen);
  const unlocked = isOpen(stars, index);
  const road = (stops: Stop[]) => stops.map(({ at: [east, north] }) => `${x(east)},${y(north)}`).join(" ");
  return (
    <main class="journey">
      <header>
        <h1>{t.journey}</h1>
        <p><b>★ {countStars(stars)}</b> / {ALL_STARS}</p>
      </header>
      <div class="island">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
          <polygon class="land" points={COAST.map(([east, north]) => `${x(east)},${y(north)}`).join(" ")} />
          <polyline class="road" points={road(STOPS)} />
          <polyline class="road done" points={road(open)} />
        </svg>
        {STOPS.map((stop, i) => (
          <button
            key={stop.id}
            type="button"
            class={`pin ${isOpen(stars, i) ? (stars[stop.id] ? "won" : "next") : "shut"}`}
            aria-pressed={stop === chosen}
            aria-label={`${i + 1}. ${stop.place[language]}. ${isOpen(stars, i) ? t.starCount(stars[stop.id] ?? 0) : t.locked}`}
            style={{ left: `${(x(stop.at[0]) / WIDTH) * 100}%`, top: `${(y(stop.at[1]) / HEIGHT) * 100}%` }}
            onClick={() => setChosen(stop)}
          >
            <span>{i + 1}</span>
          </button>
        ))}
      </div>
      <section class="stop" key={chosen.id}>
        <div class="stop-title">
          <h2>{chosen.place[language]}</h2>
          <StarRow count={stars[chosen.id] ?? 0} label={t.starCount(stars[chosen.id] ?? 0)} />
        </div>
        <ul class={unlocked ? "rivals" : "rivals shadow"}>
          {chosen.rivals.map(({ name, look }) => (
            <li key={name.en}><Face look={look} mood={unlocked ? "happy" : "calm"} /><b>{unlocked ? name[language] : "?"}</b></li>
          ))}
        </ul>
        <p class="greeting">{unlocked ? t.quote(chosen.greeting[language]) : t.winFirst(STOPS[index - 1]!.place[language])}</p>
        <p class="small">{t[chosen.level]} · {t.playTo} {chosen.target} · {t.withPartner(PARTNER.name[language])}</p>
        {problem && <p class="problem" role="alert">{problem}</p>}
        <button type="button" class="main wide" disabled={busy || !unlocked} onClick={() => onPlay(chosen)}>{busy ? t.opening : unlocked ? t.play : t.locked}</button>
        <p class="small">{t.starRule(SECOND_STAR, THIRD_STAR)}</p>
      </section>
      <button type="button" class="plain wide" onClick={onBack}>{t.home}</button>
    </main>
  );
}
