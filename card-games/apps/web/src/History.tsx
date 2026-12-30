import { uiOf } from "./games.ts";
import type { Finished } from "./history.ts";
import type { Language, Strings } from "./strings.ts";

const company = (f: Finished, t: Strings) => {
  if (f.partners.length + f.rivals.length === 0) return t.vsBots(t[f.level]);
  const bots = f.bots > 0 ? [t.andBots(f.bots)] : [];
  return [
    f.partners.length > 0 ? t.withPeople(t.list(f.partners)) : "",
    f.rivals.length > 0 ? t.againstPeople(t.list(f.rivals)) : "",
    ...bots,
  ].filter(Boolean).join(" · ");
};

export function GameList({ games, t, language }: { games: Finished[]; t: Strings; language: Language }) {
  const day = new Intl.DateTimeFormat(language === "el" ? "el-CY" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <>
      <p>{t.wonOf(games.filter((f) => f.place === 1).length, games.length)}</p>
      <ul>
        {games.map((f) => (
          <li key={f.id} class={f.place === 1 ? "won" : ""}>
            <b>{f.place === 1 ? t.wonShort : t.lostShort}</b>
            <span class="result">{f.scores.length > 0 ? f.scores.join(" – ") : t.othersLeft}</span>
            <small>{uiOf(f.game).words(t, language).title} · {company(f, t)}{f.change && <> · {t.rating} {f.change[0]} → {f.change[1]}</>}</small>
            <time dateTime={new Date(f.at).toISOString()}>{day.format(f.at)}</time>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The games finished on this device. */
export function History({ games, t, language, onBack }: { games: Finished[]; t: Strings; language: Language; onBack: () => void }) {
  return (
    <main class="learn past">
      <h1>{t.history}</h1>
      <GameList games={games} t={t} language={language} />
      <p class="note">{t.historyNote}</p>
      <button type="button" class="plain wide" onClick={onBack}>{t.home}</button>
    </main>
  );
}
